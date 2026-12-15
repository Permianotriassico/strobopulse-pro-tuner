/**
 * Screen Wake Lock manager with visibilitychange handling.
 * Safe in browsers without the Wake Lock API and never throws.
 */
export class WakeLockManager {
  private readonly onChange?: (active: boolean) => void;
  private sentinel: WakeLockSentinel | null = null;
  private desired = false;
  private disposed = false;
  private active = false;

  private readonly handleVisibilityChange = (): void => {
    if (this.disposed) return;
    if (!this.desired) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void this.requestLock();
    } else {
      void this.releaseSentinel();
    }
  };

  constructor(onChange?: (active: boolean) => void) {
    this.onChange = onChange;
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private setActive(active: boolean): void {
    if (this.active === active) return;
    this.active = active;
    try {
      this.onChange?.(active);
    } catch {
      // Listener errors must never break wake lock handling.
    }
  }

  private getWakeLock(): WakeLock | null {
    if (typeof navigator === 'undefined') return null;
    const lock = (navigator as Navigator & { wakeLock?: WakeLock }).wakeLock;
    return lock && typeof lock.request === 'function' ? lock : null;
  }

  private async requestLock(): Promise<boolean> {
    if (this.disposed || !this.desired) return false;
    if (this.sentinel) {
      return true;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return false;
    }
    const wakeLock = this.getWakeLock();
    if (!wakeLock) {
      this.setActive(false);
      return false;
    }
    try {
      const sentinel = await wakeLock.request('screen');
      if (this.disposed || !this.desired) {
        try {
          await sentinel.release();
        } catch {
          // Ignore release failures.
        }
        return false;
      }
      this.sentinel = sentinel;
      if (typeof sentinel.addEventListener === 'function') {
        sentinel.addEventListener('release', () => {
          if (this.sentinel === sentinel) {
            this.sentinel = null;
            this.setActive(false);
          }
        });
      }
      this.setActive(true);
      return true;
    } catch {
      this.sentinel = null;
      this.setActive(false);
      return false;
    }
  }

  private async releaseSentinel(): Promise<void> {
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel) {
      try {
        await sentinel.release();
      } catch {
        // Ignore release failures.
      }
    }
    this.setActive(false);
  }

  async acquire(): Promise<boolean> {
    if (this.disposed) return false;
    this.desired = true;
    return this.requestLock();
  }

  async release(): Promise<void> {
    this.desired = false;
    await this.releaseSentinel();
  }

  isActive(): boolean {
    return this.active && this.sentinel !== null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.desired = false;
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    void this.releaseSentinel();
  }
}
