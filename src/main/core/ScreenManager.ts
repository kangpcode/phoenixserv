import { BrowserWindow, screen, Display } from 'electron'

class ScreenManager {
  // Configuration constants
  private readonly SCREEN_SAFE_MARGIN = 50 // screen edge safe margin (pixels)
  private readonly DEBOUNCE_TIME = 500 // debounce time (milliseconds)

  // State management
  private boundHandlers: { [event: string]: () => void } = {}
  private debounceTimer: NodeJS.Timeout | null = null
  private lastValidBounds?: { x: number; y: number; width: number; height: number }

  private window: BrowserWindow | undefined

  /**
   * Initialize display listeners
   */
  initWatch() {
    this.boundHandlers['display-added'] = this.handleDisplayChange.bind(this)
    this.boundHandlers['display-removed'] = this.handleDisplayChange.bind(this)
    this.boundHandlers['display-metrics-changed'] = this.handleDisplayChange.bind(this)

    Object.entries(this.boundHandlers).forEach(([event, handler]) => {
      screen.on(event as any, handler)
    })
  }

  initWindow(window: BrowserWindow) {
    this.window = window
  }

  /**
   * Destroy listeners (prevent memory leaks)
   */
  destroy() {
    Object.entries(this.boundHandlers).forEach(([event, handler]) => {
      screen.off(event as any, handler)
    })
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
  }

  /**
   * Handle display change events (debounced)
   */
  private handleDisplayChange() {
    if (this.debounceTimer) clearTimeout(this.debounceTimer)
    this.debounceTimer = setTimeout(() => {
      this.repositionAllWindows()
      this.debounceTimer = null
    }, this.DEBOUNCE_TIME)
  }

  /**
   * Reposition all windows
   */
  repositionAllWindows() {
    if (!this.window) {
      return
    }
    if (!this.isWindowInSafeArea(this.window)) {
      this.safeReposition(this.window)
    }
  }

  /**
   * Safely reset window position and size
   */
  private safeReposition(win: BrowserWindow) {
    const display = this.getBestDisplayForWindow(win)
    if (!display) return

    // 1. Fix the window size
    const [maxWidth, maxHeight] = this.getMaxWindowSize(display)
    const [winWidth, winHeight] = win.getSize()

    const newWidth = Math.min(winWidth, maxWidth)
    const newHeight = Math.min(winHeight, maxHeight)

    // 2. Fix the window position
    const [x, y] = this.getSafePosition(win, display, newWidth, newHeight)

    // 3. Apply the new size and position
    if (newWidth !== winWidth || newHeight !== winHeight) {
      win.setSize(newWidth, newHeight)
    }
    win.setPosition(x, y)

    // Record the last valid position
    this.lastValidBounds = { x, y, width: newWidth, height: newHeight }
  }

  /**
   * Check whether the window is fully inside the safe area (any overflow returns false)
   */
  private isWindowInSafeArea(win: BrowserWindow): boolean {
    const displays = screen.getAllDisplays()
    const [winX, winY] = win.getPosition()
    const [winWidth, winHeight] = win.getSize()

    // The four corner coordinates of the window
    const winCorners = [
      { x: winX, y: winY }, // top-left
      { x: winX + winWidth, y: winY }, // top-right
      { x: winX, y: winY + winHeight }, // bottom-left
      { x: winX + winWidth, y: winY + winHeight } // bottom-right
    ]

    // Check that every corner is inside at least one display
    for (const corner of winCorners) {
      let cornerInDisplay = false

      for (const display of displays) {
        const { x, y, width, height } = display.bounds
        if (corner.x >= x && corner.x <= x + width && corner.y >= y && corner.y <= y + height) {
          cornerInDisplay = true
          break
        }
      }

      // If any corner is outside every display, treat it as unsafe
      if (!cornerInDisplay) {
        return false
      }
    }

    // All corners are inside displays; record the last valid position
    this.lastValidBounds = {
      x: winX,
      y: winY,
      width: winWidth,
      height: winHeight
    }
    return true
  }

  /**
   * Find the best display for the window
   */
  private getBestDisplayForWindow(win: BrowserWindow): Display | null {
    const displays = screen.getAllDisplays()
    if (displays.length === 0) return null

    const [winX, winY] = win.getPosition()
    const [winWidth, winHeight] = win.getSize()

    // Prefer the display containing the window center
    const winCenterX = winX + winWidth / 2
    const winCenterY = winY + winHeight / 2

    const displayContainingCenter = displays.find((display) => {
      const { x, y, width, height } = display.bounds
      return (
        winCenterX >= x && winCenterX <= x + width && winCenterY >= y && winCenterY <= y + height
      )
    })

    // If the window center is on no display, choose the display with the largest overlap
    if (!displayContainingCenter) {
      let maxOverlap = 0
      let bestDisplay = displays[0]

      for (const display of displays) {
        const { x, y, width, height } = display.bounds
        const overlapX = Math.max(0, Math.min(winX + winWidth, x + width) - Math.max(winX, x))
        const overlapY = Math.max(0, Math.min(winY + winHeight, y + height) - Math.max(winY, y))
        const overlapArea = overlapX * overlapY

        if (overlapArea > maxOverlap) {
          maxOverlap = overlapArea
          bestDisplay = display
        }
      }
      return bestDisplay
    }

    return displayContainingCenter
  }

  /**
   * Compute the maximum allowed size of the window on the current display
   */
  private getMaxWindowSize(display: Display): [number, number] {
    const { workArea } = display
    return [
      workArea.width - this.SCREEN_SAFE_MARGIN * 2,
      workArea.height - this.SCREEN_SAFE_MARGIN * 2
    ]
  }

  /**
   * Compute a safe window position
   */
  private getSafePosition(
    win: BrowserWindow,
    display: Display,
    winWidth: number,
    winHeight: number
  ): [number, number] {
    const { workArea } = display

    // Compute the available position range
    const minX = workArea.x + this.SCREEN_SAFE_MARGIN
    const minY = workArea.y + this.SCREEN_SAFE_MARGIN
    const maxX = workArea.x + workArea.width - winWidth - this.SCREEN_SAFE_MARGIN
    const maxY = workArea.y + workArea.height - winHeight - this.SCREEN_SAFE_MARGIN

    // Try the last valid position if it exists and is valid
    if (this.lastValidBounds) {
      const { x, y } = this.lastValidBounds
      if (x >= minX && x <= maxX && y >= minY && y <= maxY) {
        return [x, y]
      }
    }

    // Center by default
    const centerX = workArea.x + (workArea.width - winWidth) / 2
    const centerY = workArea.y + (workArea.height - winHeight) / 2

    return [
      Math.floor(Math.min(Math.max(centerX, minX), maxX)),
      Math.floor(Math.min(Math.max(centerY, minY), maxY))
    ]
  }
}

// Singleton export
export default new ScreenManager()
