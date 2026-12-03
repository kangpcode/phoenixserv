import { shell } from 'electron'
import { machineId } from '@shared/machineId'
import axios from 'axios'
import { getAxiosProxy } from '../../fork/util/Axios'
import http from 'http'
import url from 'url'
import { I18nT } from '@lang/runtime'
import { buildInternalApiHeaders, buildInternalApiUrl } from '@shared/InternalApi'

// Constant definitions
const GITHUB_AUTH_URL = 'https://github.com/login/oauth/authorize'
/**
 * GitHub OAuth
 */
class OAuth {
  private code = ''
  private server: http.Server | null = null
  private readonly PORT = 32481
  private readonly REDIRECT_URI = `http://127.0.0.1:${this.PORT}/callback`
  // PhoeniXServ's own GitHub App OAuth client ID.
  // Override at build/runtime with PHOENIXSERV_GITHUB_CLIENT_ID; never reuse FlyEnv's app.
  private readonly GITHUB_CLIENT_ID =
    process.env.PHOENIXSERV_GITHUB_CLIENT_ID?.trim() ||
    'REPLACE_WITH_PHOENIXSERV_GITHUB_APP_CLIENT_ID'
  private readonly SCOPES = [] // Requested permission scopes
  private isCancelled = false
  private uuid = ''

  /**
   * Request the server API with the code to get user info
   * @private
   */
  private async login() {
    try {
      if (!this.uuid) {
        this.uuid = await machineId()
      }
      const data = {
        uuid: this.uuid,
        code: this.code,
        redirect_uri: this.REDIRECT_URI
      }

      console.log('Sending login request to the server:', data)

      const res = await axios({
        url: buildInternalApiUrl('/api/app/user_github_auth_by_code'),
        method: 'post',
        headers: buildInternalApiHeaders(),
        data,
        proxy: getAxiosProxy(),
        timeout: 30000 // 30 second timeout
      })

      console.log('Server response:', res.data)

      if (res.data && res.data?.data?.user) {
        return res.data.data
      } else {
        throw new Error(res.data?.message || I18nT('licenses.loginFail'))
      }
    } catch (error: any) {
      console.error('Login process failed:', error)
      throw error
    }
  }

  /**
   * Create an HTTP server to receive the GitHub callback
   */
  private createServer(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer(async (req, res) => {
        if (!req.url) {
          res.writeHead(400)
          res.end('Bad Request')
          return
        }

        const parsedUrl = url.parse(req.url, true)

        if (parsedUrl.pathname === '/callback') {
          const code = parsedUrl.query.code as string
          const error = parsedUrl.query.error as string
          const errorDescription = parsedUrl.query.error_description as string

          if (this.isCancelled) {
            res.writeHead(200, { 'Content-Type': 'text/html' })
            res.end(
              this.getHtmlResponse(
                I18nT('licenses.oauthCanceledTitle'),
                I18nT('licenses.oauthCanceledMessage')
              )
            )
            return
          }

          if (error) {
            // GitHub returned an error
            res.writeHead(200, { 'Content-Type': 'text/html' })
            res.end(
              this.getHtmlResponse(
                I18nT('licenses.oauthFailedTitle'),
                I18nT('licenses.oauthFailedMessage', {
                  error
                }),
                errorDescription
              )
            )

            reject(new Error(errorDescription || error))
            this.closeServer()
            return
          }

          if (code) {
            this.code = code

            // Send the success response page
            res.writeHead(200, { 'Content-Type': 'text/html' })
            res.end(
              this.getHtmlResponse(
                I18nT('licenses.oauthSuccessTitle'),
                I18nT('licenses.oauthSuccessMessage'),
                '',
                true
              )
            )

            // Close the server
            setTimeout(() => {
              this.closeServer()
            }, 1000)

            resolve(code)
          } else {
            // No code parameter
            res.writeHead(200, { 'Content-Type': 'text/html' })
            res.end(
              this.getHtmlResponse(
                I18nT('licenses.oauthFailedTitle'),
                I18nT('licenses.oauthFailedByNoAuthCode')
              )
            )

            reject(new Error(I18nT('licenses.oauthFailedByNoAuthCode')))
            this.closeServer()
          }
        } else if (parsedUrl.pathname === '/health') {
          // Health check endpoint
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ status: 'ok', port: this.PORT }))
        } else {
          res.writeHead(404)
          res.end('Not Found')
        }
      })

      this.server.on('error', (err) => {
        console.error('HTTP server error:', err)
        if (!this.isCancelled) {
          reject(err)
        }
      })

      this.server.on('clientError', (err, socket) => {
        console.error('Client connection error:', err)
        socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
      })

      this.server.listen(this.PORT, '127.0.0.1', () => {
        console.log(`OAuth callback server started, listening on port ${this.PORT}`)
      })

      // Set the timeout
      setTimeout(() => {
        if (this.server && this.server.listening) {
          console.log('Server startup timed out, shutting down...')
          this.closeServer()
          reject(new Error(I18nT('licenses.oauthTimeout')))
        }
      }, 60000)
    })
  }

  /**
   * Generate the HTML response page
   */
  private getHtmlResponse(
    title: string,
    message: string,
    detail?: string,
    autoClose: boolean = false
  ): string {
    return `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>${title}</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              display: flex;
              justify-content: center;
              align-items: center;
              height: 100vh;
              margin: 0;
              background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              color: white;
              text-align: center;
            }
            .container {
              background: rgba(255, 255, 255, 0.1);
              backdrop-filter: blur(10px);
              padding: 40px;
              border-radius: 20px;
              box-shadow: 0 8px 32px rgba(0, 0, 0, 0.1);
              max-width: 500px;
              width: 90%;
            }
            h1 {
              margin-top: 0;
              font-size: 2.5em;
              margin-bottom: 20px;
            }
            p {
              font-size: 1.2em;
              line-height: 1.6;
              margin-bottom: 10px;
            }
            .detail {
              font-size: 0.9em;
              opacity: 0.8;
              margin-top: 20px;
              padding: 10px;
              background: rgba(0, 0, 0, 0.2);
              border-radius: 8px;
            }
            .loading {
              display: ${autoClose ? 'block' : 'none'};
              width: 50px;
              height: 50px;
              border: 3px solid rgba(255, 255, 255, 0.3);
              border-radius: 50%;
              border-top-color: #fff;
              animation: spin 1s ease-in-out infinite;
              margin: 30px auto;
            }
            @keyframes spin {
              to { transform: rotate(360deg); }
            }
          </style>
        </head>
        <body>
          <div class="container">
            <h1>${title}</h1>
            <p>${message}</p>
            ${detail ? `<div class="detail">${detail}</div>` : ''}
            <div class="loading"></div>
          </div>
          ${
            autoClose
              ? `
            <script>
              setTimeout(() => {
                window.close();
              }, 2000);
            </script>
          `
              : ''
          }
        </body>
      </html>
    `
  }

  /**
   * Close the HTTP server
   */
  private closeServer() {
    if (this.server) {
      try {
        this.server.close()
        console.log('OAuth callback server closed')
      } catch (err) {
        console.error('Error closing the server:', err)
      } finally {
        this.server = null
      }
    }
  }

  /**
   * Build the GitHub authorization URL
   */
  private getAuthUrl(): string {
    const params = new URLSearchParams({
      client_id: this.GITHUB_CLIENT_ID,
      redirect_uri: this.REDIRECT_URI,
      scope: this.SCOPES.join(' '),
      state: this.generateState(), // prevents CSRF attacks
      allow_signup: 'true'
    })

    return `${GITHUB_AUTH_URL}?${params.toString()}`
  }

  /**
   * Generate a random state parameter
   */
  private generateState(): string {
    return (
      Math.random().toString(36).substring(2) +
      Date.now().toString(36) +
      Math.random().toString(36).substring(2)
    )
  }

  /**
   * Start the OAuth flow
   */
  private async startAuthFlow(): Promise<string> {
    // Create the server first
    const serverPromise = this.createServer()

    // Build the GitHub authorization URL
    const authUrl = this.getAuthUrl()
    console.log('GitHub authorization URL:', authUrl)

    await shell.openExternal(authUrl)

    // Wait for the user to authorize and return the code
    return await serverPromise
  }

  /**
   * Start the authorization login
   * Starts an HTTP server on port 32481 to receive the code
   * After receiving the code, call login to get user info
   */
  startOAuth(): Promise<any> {
    return new Promise(async (resolve, reject) => {
      try {
        this.isCancelled = false

        // Start the authorization flow to get the code
        const code = await this.startAuthFlow()

        if (code && !this.isCancelled) {
          this.code = code
          // Use the code to call the server login API
          const res = await this.login()
          resolve(res)
        }
      } catch (error: any) {
        console.error('OAuth flow failed:', error)
        reject(error)
      } finally {
        this.closeServer()
      }
    })
  }

  /**
   * Cancel the authorization login
   * Close the HTTP service
   */
  cancel() {
    console.log('User cancelled the authorization flow')
    this.isCancelled = true
    this.closeServer()
  }
}

export default new OAuth()
