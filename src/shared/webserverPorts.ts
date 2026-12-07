export interface WebserverPortDefaults {
  nginx: number
  nginx_ssl: number
  apache: number
  apache_ssl: number
  caddy: number
  caddy_ssl: number
  frankenphp: number
  frankenphp_ssl: number
}

/**
 * Distinct defaults let every built-in web server listen at the same time:
 * Nginx 80/443, Apache 8080/8443, Caddy 8081/8444, FrankenPHP 8082/8445.
 */
export const DEFAULT_WEBSERVER_PORTS: WebserverPortDefaults = {
  nginx: 80,
  nginx_ssl: 443,
  apache: 8080,
  apache_ssl: 8443,
  caddy: 8081,
  caddy_ssl: 8444,
  frankenphp: 8082,
  frankenphp_ssl: 8445
}

const PORT_KEYS = Object.keys(DEFAULT_WEBSERVER_PORTS) as Array<keyof WebserverPortDefaults>

export function isValidPort(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) > 0 && (value as number) <= 65535
}

/**
 * Merge saved preferences over the built-in defaults. Invalid or missing
 * values fall back per key, so a partially written config cannot break site
 * creation or start a server on port 0.
 */
export function resolveWebserverPorts(
  saved?: Partial<Record<keyof WebserverPortDefaults, unknown>> | null
): WebserverPortDefaults {
  const ports = { ...DEFAULT_WEBSERVER_PORTS }
  if (!saved) return ports
  for (const key of PORT_KEYS) {
    const value = Number(saved[key])
    if (isValidPort(value)) ports[key] = value
  }
  return ports
}
