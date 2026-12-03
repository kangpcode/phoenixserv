import { EventEmitter } from 'events'
import { join } from 'path'
import { Tray, nativeImage, screen, Menu, BrowserWindow, Display } from 'electron'
import NativeImage = Electron.NativeImage
import Rectangle = Electron.Rectangle
import { isWindows } from '@shared/utils'
import type { TrayPopupSide, TrayState } from '@shared/Tray'
import { I18nT } from '@lang/runtime'
import logger from '../core/Logger'
import { loadStaticNativeImage } from '../utils/StaticAsset'
import MenuItemConstructorOptions = Electron.MenuItemConstructorOptions

interface TrayPopupPlacement {
  x: number
  y: number
  side: TrayPopupSide
  arrowOffset: number
  fits: boolean
}

export default class TrayManager extends EventEmitter {
  normalIcon: NativeImage
  activeIcon: NativeImage
  stopIcon: NativeImage
  runIcon: NativeImage
  active: boolean
  tray: Tray
  style: 'modern' | 'classic' | '' = ''
  status: TrayState | undefined
  show: boolean = false
  clicking: boolean = false
  window: BrowserWindow | undefined
  private lastBlurCloseAt: number = 0
  private alwaysOnTopArmed: boolean = false
  private popupGeneration: number = 0
  private blurArmTimer: ReturnType<typeof setTimeout> | undefined
  private layoutNonce: number = 0
  private layoutAppliedResolver: (() => void) | undefined
  // Popup design size (WindowManager also creates the window at 270x435); the DIP size is constant at any DPI.
  // Positioning and moving must use this constant: under Win11 fractional scaling a bare setPosition makes the window
  // grow 1-2px on every call and the popup gets bigger; reading getBounds() feeds system rounding jitter back into positioning.
  // setBounds pins the design size on every open, so DPI-change drift corrects itself.
  private popupSize = { width: 270, height: 435 }

  constructor() {
    super()
    this.active = false
    this.normalIcon = loadStaticNativeImage('32x32.png', '32x32@2x.png', '512x512.png')
    this.activeIcon = loadStaticNativeImage(
      '32x32_active.png',
      '32x32_active@2x.png',
      '32x32.png',
      '512x512.png'
    )
    const size = isWindows() ? 9 : 10
    const rawStop = loadStaticNativeImage('stop.png')
    this.stopIcon = rawStop.isEmpty() ? rawStop : rawStop.resize({ width: size, height: size })
    const rawRun = loadStaticNativeImage('run.png')
    this.runIcon = rawRun.isEmpty() ? rawRun : rawRun.resize({ width: size, height: size })
    this.tray = new Tray(this.normalIcon)
    this.tray.setToolTip('PhoeniXServ')
    this.onBlur = this.onBlur.bind(this)
  }

  addModernStyleListener() {
    if (this.tray.isDestroyed()) return
    if (!isWindows()) {
      this.tray.on('click', this.handleTrayClick)
    }
    this.tray.on('right-click', this.handleTrayClick)
    this.tray.on('double-click', () => {
      this.closePopup()
      this.emit('double-click')
    })
  }

  setStyle(style: 'modern' | 'classic') {
    if (this.tray.isDestroyed()) return
    console.log('setStyle: ', style, this.style)
    if (this.style === style) {
      return
    }
    this.style = style
    this.emit('style-changed', style)
    if (style === 'classic') {
      this.tray.removeAllListeners()
      if (this.status) {
        this.menuChange(this.status)
      }
    } else {
      this.tray.setContextMenu(null)
    }
  }

  menuChange(status: TrayState) {
    if (this.tray.isDestroyed()) return
    this.status = status
    if (this.style !== 'classic') {
      return
    }
    const menus: MenuItemConstructorOptions[] = []
    menus.push({
      label: status.groupIsRunning ? I18nT('common.state.running') : I18nT('tray.notRun'),
      type: 'normal',
      enabled: !status.groupDisabled,
      icon: status.groupIsRunning ? this.runIcon : this.stopIcon,
      click: () => {
        console.log('action serviceAll !!!')
        this.emit('action', 'groupDo')
      }
    })
    menus.push({
      type: 'separator'
    })

    const startupGroups = status?.startupGroups ?? []
    const service = status?.service ?? []

    for (const group of startupGroups) {
      menus.push({
        label: group.name,
        type: 'normal',
        enabled: !group.disabled && !group.running,
        icon: group.run ? this.runIcon : this.stopIcon,
        click: () => {
          this.emit('action', 'startupGroupDo', group.id)
        }
      })
    }

    if (startupGroups.length > 0 && service.length > 0) {
      menus.push({ type: 'separator' })
    }

    for (const item of service) {
      menus.push({
        label: item.label,
        type: 'normal',
        enabled: !item.disabled && !item.running,
        icon: item.run ? this.runIcon : this.stopIcon,
        click: () => {
          console.log('action service: ', item)
          this.emit('action', 'switchChange', item?.typeFlag ?? item?.id)
        }
      })
    }

    // Separators do not count against the 15-item limit; fixed actions are appended after the groups and always stay on top.
    let itemCount = 0
    const overflowIndex = menus.findIndex((item) => item.type !== 'separator' && ++itemCount > 15)
    if (overflowIndex >= 0) {
      const overflow = menus.splice(overflowIndex)
      if (menus[menus.length - 1]?.type === 'separator') {
        menus.pop()
      }
      menus.push({ label: I18nT('tray.more'), type: 'submenu', submenu: overflow })
    }

    if (startupGroups.length > 0 || service.length > 0) {
      menus.push({ type: 'separator' })
    }

    menus.push({
      label: I18nT('tray.showMainWin'),
      type: 'normal',
      click: () => {
        this.emit('action', 'show')
      }
    })
    menus.push({
      label: I18nT('tray.exit'),
      type: 'normal',
      click: () => {
        this.emit('action', 'exit')
      }
    })
    const contextMenu = Menu.buildFromTemplate(menus)

    this.tray.setContextMenu(contextMenu)
  }

  iconChange(status: boolean) {
    // The renderer may still send state IPC while exiting; after the tray is destroyed never update the native object.
    if (this.tray.isDestroyed()) return
    this.active = status
    this.tray.setImage(this.active ? this.activeIcon : this.normalIcon)
  }

  onBlur(event: Event) {
    event.preventDefault()
    if (!this.clicking) {
      this.lastBlurCloseAt = Date.now()
      this.closePopup()
    }
  }

  /**
   * Bind the newly created popup window. Switching the tray style (modern to classic to modern) destroys and recreates the window,
   * so the state flags must be reset together.
   */
  attachWindow(win: BrowserWindow) {
    this.closePopup()
    this.window = win
    this.show = false
    this.clicking = false
    this.alwaysOnTopArmed = false
  }

  /** Sync the layout before showing. Bind the blur listener before show so a blur during opening is not missed.
   * Windows leaves a short buffer for foreground switching of the tray menu; check the real focus at the end.
  async openPopup(x: number, y: number, side: TrayPopupSide, arrowOffset: number) {
    const win = this.window
    if (this.tray.isDestroyed() || !win || win.isDestroyed()) {
      return
    }
    this.closePopup()
    const generation = this.popupGeneration
    // Set the intent flag first: the layout acknowledgement is async, and a second click meanwhile must toggle to "close" correctly
    this.show = true
    this.clicking = true
    win.removeListener('blur', this.onBlur)
    // Wait until the renderer really applied the direction/arrow before showing; sending IPC without waiting for the ack makes the window
    // visible while the layout lands later, so the arrow renders one frame at the old position and visibly jumps ("flicker").
    await this.syncPopupLayout(side, arrowOffset)
    if (
      !this.show ||
      generation !== this.popupGeneration ||
      win !== this.window ||
      this.tray.isDestroyed() ||
      win.isDestroyed()
    ) {
      // Closed during the wait (fast toggle), so skip this open
      return
    }
    // setBounds pins the size back to the design value: bare setPosition under Win11 fractional scaling
    // makes the window grow 1-2px on every call and the popup gets bigger
    win.setBounds({ x: Math.round(x), y: Math.round(y), ...this.popupSize })
    if (!this.alwaysOnTopArmed) {
      // Topmost only needs to be set once; resetting it every time disturbs z-order and may add flicker
      win.setAlwaysOnTop(true, 'screen-saver')
      this.alwaysOnTopArmed = true
    }
    win.moveTop()
    win.on('blur', this.onBlur)
    this.clicking = isWindows()
    win.show()
    if (isWindows() && this.show && generation === this.popupGeneration) {
      this.blurArmTimer = setTimeout(() => {
        this.blurArmTimer = undefined
        if (!this.show || generation !== this.popupGeneration || win.isDestroyed()) {
          return
        }
        this.clicking = false
        // A blur already happened during the buffer, so do not wait for another blur before closing.
        if (!win.isFocused()) {
          this.lastBlurCloseAt = Date.now()
          this.closePopup()
        }
      }, 250)
    }
  }

  /** Close the popup: really hide it. A hidden window cannot intercept clicks (issue #869),
   * so no fake hiding such as setOpacity(0), which avoids a missing frame when showing again
  closePopup() {
    const win = this.window
    this.show = false
    this.clicking = false
    this.popupGeneration += 1
    if (this.blurArmTimer !== undefined) {
      clearTimeout(this.blurArmTimer)
      this.blurArmTimer = undefined
    }
    this.layoutAppliedResolver?.()
    this.layoutAppliedResolver = undefined
    if (!win || win.isDestroyed()) {
      return
    }
    win.removeListener('blur', this.onBlur)
    if (win.isFocused()) {
      // Give focus back proactively so the window does not keep keyboard input while hiding
      win.blur()
    }
    win.hide()
  }

  handleTrayClick = (event: any) => {
    if (this.tray.isDestroyed()) return
    event?.preventDefault?.()
    if (!this.show && Date.now() - this.lastBlurCloseAt < 350) {
      // On Windows, clicking the icon while the popup is open fires blur (which already closes it) and then click;
      // at that point this.show is false, and handling it normally would reopen the popup that was just closed
      return
    }
    this.clicking = true
    this.window?.removeListener('blur', this.onBlur)
    const { x, y, side, arrowOffset } = this.resolvePlacement()
    this.emit('click', x, y, arrowOffset, !this.show, side)
  }

  /** Popup direction relative to the icon and arrow offset, synced to the renderer before showing */
  getPopupLayout() {
    if (this.tray.isDestroyed()) return
    const { side, arrowOffset } = this.resolvePlacement()
    return { side, arrowOffset }
  }

  /** Push the direction/arrow to the renderer once (dom-ready warm-up, no ack wait) */
  pushPopupLayout() {
    const layout = this.getPopupLayout()
    if (!layout) return
    const { side, arrowOffset } = layout
    this.sendPopupLayout(side, arrowOffset)
  }

  /** Acknowledgement that the renderer applied the latest layout, forwarded by IPCHandler */
  notifyLayoutApplied(nonce: number) {
    if (nonce === this.layoutNonce) {
      this.layoutAppliedResolver?.()
      this.layoutAppliedResolver = undefined
    }
  }

  /** Send the layout and wait for the renderer ack; a lost ack falls back to a timeout and never blocks opening */
  private syncPopupLayout(side: TrayPopupSide, arrowOffset: number): Promise<void> {
    if (!this.sendPopupLayout(side, arrowOffset)) {
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.layoutAppliedResolver = undefined
        resolve()
      }, 150)
      this.layoutAppliedResolver = () => {
        clearTimeout(timer)
        resolve()
      }
    })
  }

  private sendPopupLayout(side: TrayPopupSide, arrowOffset: number): boolean {
    const win = this.window
    if (!win || win.isDestroyed()) {
      return false
    }
    this.layoutNonce += 1
    win.webContents.send('command', 'APP:Tray-Popup-Layout', 'APP:Tray-Popup-Layout', {
      side,
      arrowOffset,
      nonce: this.layoutNonce
    })
    return true
  }

  private resolvePlacement(): TrayPopupPlacement {
    let trayBounds = this.tray.getBounds()
    // Linux tray (AppIndicator/StatusNotifier) getBounds() is always 0; on click the cursor is on the icon, so use the cursor position instead
    if (trayBounds.width <= 0 || trayBounds.height <= 0) {
      const cursor = screen.getCursorScreenPoint()
      const { workArea } = screen.getDisplayNearestPoint(cursor)
      // The bottom panel anchors at its top edge, otherwise an upward popup covers the panel
      const y = Math.min(cursor.y, workArea.y + workArea.height)
      trayBounds = { x: cursor.x, y, width: 1, height: 1 }
    }
    // Size must not be read live from getBounds(): the rounded system value jitters with position/DPI,
    // and using it to position would amplify the error; use the design size, which differs from the render by at most 1px.
    const size = this.popupSize
    const centerX = trayBounds.x + trayBounds.width * 0.5
    const centerY = trayBounds.y + trayBounds.height * 0.5
    // The icon may be on a secondary display; positioning and bounds checks must use that display
    const display = screen.getDisplayNearestPoint({
      x: Math.round(centerX),
      y: Math.round(centerY)
    })
    const side = this.getPopupSide(display, trayBounds)
    const placement = this.getPopupPlacement(display, side, trayBounds, size)
    logger.info(
      `[tray] popup ${placement.side} x=${placement.x} y=${placement.y} arrow=${placement.arrowOffset}` +
        ` icon=${trayBounds.x},${trayBounds.y},${trayBounds.width},${trayBounds.height}`
    )
    return placement
  }

  /**
   * The side of the workArea where the tray icon falls outside is the taskbar side, so the popup expands the other way.
   * When the taskbar auto-hides, the workArea equals the screen and no edge can be detected, so fall back to the icon's half-screen:
   * a vertical taskbar (icon squeezed into a screen corner, usually closer to the top/bottom edge) is then treated as horizontal,
   * opening the popup above/below the icon instead of beside it - a known limitation, since a corner position cannot be classified reliably.
   */
  private getPopupSide(display: Display, trayBounds: Rectangle): TrayPopupSide {
    const { workArea } = display
    const areaRight = workArea.x + workArea.width
    const areaBottom = workArea.y + workArea.height
    if (trayBounds.y < workArea.y) {
      return 'down'
    }
    if (trayBounds.y + trayBounds.height > areaBottom) {
      return 'up'
    }
    if (trayBounds.x < workArea.x) {
      return 'right'
    }
    if (trayBounds.x + trayBounds.width > areaRight) {
      return 'left'
    }
    const { bounds } = display
    return trayBounds.y + trayBounds.height * 0.5 < bounds.y + bounds.height * 0.5 ? 'down' : 'up'
  }

  private getPopupPlacement(
    display: Display,
    side: TrayPopupSide,
    trayBounds: Rectangle,
    size: { width: number; height: number }
  ): TrayPopupPlacement {
    const horizontal = side === 'up' || side === 'down'
    // When the preferred direction does not fit, use the other one: up/down are alternatives, and a left/right taskbar falls back to above/below
    const candidates: TrayPopupSide[] = horizontal
      ? [side, side === 'up' ? 'down' : 'up']
      : [side, 'up', 'down']
    for (const candidate of candidates) {
      const placement = this.buildPlacement(display, candidate, trayBounds, size)
      if (placement.fits) {
        return placement
      }
    }
    // When the workArea is smaller than the popup nothing fits; fall back to the preferred direction and pin to the top/left edge of the workArea,
    // so it is never pushed entirely off screen (the other side cannot fit and the window size is fixed)
    const { workArea } = display
    const areaBottom = workArea.y + workArea.height
    const fallback = this.buildPlacement(display, side, trayBounds, size)
    return {
      ...fallback,
      y: Math.round(
        Math.min(Math.max(fallback.y, workArea.y), Math.max(workArea.y, areaBottom - size.height))
      )
    }
  }

  private buildPlacement(
    display: Display,
    side: TrayPopupSide,
    trayBounds: Rectangle,
    size: { width: number; height: number }
  ): TrayPopupPlacement {
    const { workArea } = display
    const areaRight = workArea.x + workArea.width
    const areaBottom = workArea.y + workArea.height
    const centerX = trayBounds.x + trayBounds.width * 0.5
    const centerY = trayBounds.y + trayBounds.height * 0.5
    const clamp = (value: number, min: number, max: number) =>
      Math.round(Math.min(Math.max(value, min), Math.max(min, max)))

    if (side === 'up' || side === 'down') {
      // Same column as the icon: center horizontally on the icon, with the arrow aligned to the icon center
      const x = clamp(centerX - size.width * 0.5, workArea.x, areaRight - size.width)
      const y =
        side === 'up'
          ? trayBounds.y - size.height - 10
          : Math.max(trayBounds.y + trayBounds.height, workArea.y)
      const arrowOffset = clamp(centerX - x - 6, 15, size.width - 21)
      const fits = side === 'up' ? y >= workArea.y : y + size.height <= areaBottom
      return { x, y: Math.round(y), side, arrowOffset, fits }
    }
    // Same row as the icon: center vertically on the icon, with the arrow aligned to the icon center
    const x = side === 'right' ? workArea.x : areaRight - size.width
    const y = clamp(centerY - size.height * 0.5, workArea.y, areaBottom - size.height)
    const arrowOffset = clamp(centerY - y - 6, 15, size.height - 21)
    const fits =
      (side === 'right' ? x + size.width <= areaRight : x >= workArea.x) &&
      areaBottom - size.height >= workArea.y
    return { x, y, side, arrowOffset, fits }
  }

  destroy() {
    this.closePopup()
    if (this.tray.isDestroyed()) return
    this.tray.removeAllListeners()
    this.tray.setContextMenu(null)
    this.tray.destroy()
  }
}
