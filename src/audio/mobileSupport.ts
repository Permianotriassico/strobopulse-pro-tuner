import type {
  MicrophoneErrorDetail,
  MobileEnvironmentInfo,
} from '@shared/types';

export interface MobileEnvironmentOverrides {
  userAgent?: string;
  maxTouchPoints?: number;
  protocol?: string;
  isSecureContext?: boolean;
  displayModeStandalone?: boolean;
  navigatorStandalone?: boolean;
  hasMediaDevices?: boolean;
  hasAudioWorklet?: boolean;
  hasWakeLock?: boolean;
}

function getBrowserNavigator(): Navigator | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return navigator;
}

function getBrowserWindow(): Window | undefined {
  if (typeof window === 'undefined') return undefined;
  return window;
}

function getBrowserLocation(): Location | undefined {
  if (typeof location === 'undefined') return undefined;
  return location;
}

function isSecureProtocol(protocol: string): boolean {
  const normalized = protocol.toLowerCase();
  if (normalized === 'https:' || normalized === 'wss:') return true;
  return false;
}

function detectStandaloneFromMatchMedia(): boolean {
  const win = getBrowserWindow();
  if (!win || typeof win.matchMedia !== 'function') return false;
  try {
    return win.matchMedia('(display-mode: standalone)').matches === true;
  } catch {
    return false;
  }
}

function detectMediaDevices(): boolean {
  const nav = getBrowserNavigator();
  if (!nav) return false;
  const mediaDevices = (nav as Navigator & {
    mediaDevices?: MediaDevices;
  }).mediaDevices;
  return Boolean(
    mediaDevices && typeof mediaDevices.getUserMedia === 'function',
  );
}

function detectAudioWorklet(): boolean {
  try {
    if (typeof AudioWorkletNode !== 'undefined') return true;
    if (typeof AudioContext !== 'undefined') {
      return typeof (AudioContext.prototype as AudioContext & {
        audioWorklet?: unknown;
      }).audioWorklet !== 'undefined';
    }
  } catch {
    return false;
  }
  return false;
}

function detectWakeLock(): boolean {
  const nav = getBrowserNavigator();
  if (!nav) return false;
  const wakeLock = (nav as Navigator & {
    wakeLock?: { request?: unknown };
  }).wakeLock;
  return Boolean(wakeLock && typeof wakeLock.request === 'function');
}

function detectInAppWebView(userAgent: string): {
  isInAppWebView: boolean;
  inAppName: string | null;
} {
  if (/MicroMessenger/i.test(userAgent)) {
    return { isInAppWebView: true, inAppName: '微信内置浏览器' };
  }
  if (
    /QQ\//i.test(userAgent) ||
    (/MQQBrowser/i.test(userAgent) && /QQ/i.test(userAgent))
  ) {
    return { isInAppWebView: true, inAppName: 'QQ 内置浏览器' };
  }
  if (/Weibo/i.test(userAgent)) {
    return { isInAppWebView: true, inAppName: '微博内置浏览器' };
  }
  if (/DingTalk/i.test(userAgent)) {
    return { isInAppWebView: true, inAppName: '钉钉内置浏览器' };
  }
  if (/BytedanceWebview|Aweme/i.test(userAgent)) {
    return { isInAppWebView: true, inAppName: '抖音内置浏览器' };
  }
  if (/Line\//i.test(userAgent)) {
    return { isInAppWebView: true, inAppName: 'LINE 内置浏览器' };
  }
  if (/;\s*wv\b/i.test(userAgent)) {
    return { isInAppWebView: true, inAppName: 'App 内置浏览器' };
  }
  return { isInAppWebView: false, inAppName: null };
}

export function detectMobileEnvironment(
  overrides: MobileEnvironmentOverrides = {},
): MobileEnvironmentInfo {
  const nav = getBrowserNavigator();
  const loc = getBrowserLocation();
  const win = getBrowserWindow();

  const userAgent = overrides.userAgent ?? nav?.userAgent ?? '';
  const maxTouchPoints = overrides.maxTouchPoints ?? nav?.maxTouchPoints ?? 0;
  const protocol = overrides.protocol ?? loc?.protocol ?? '';

  const isIOS =
    /iPhone|iPad|iPod/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
  const isAndroid = /Android/i.test(userAgent);
  const isMobile = isIOS || isAndroid;
  const isSafari =
    /Safari/i.test(userAgent) &&
    !/Chrome|CriOS|FxiOS|EdgiOS|Android/i.test(userAgent);

  const { isInAppWebView, inAppName } = detectInAppWebView(userAgent);

  const isSecureContext =
    overrides.isSecureContext ??
    (typeof win?.isSecureContext === 'boolean'
      ? win.isSecureContext
      : isSecureProtocol(protocol));

  const displayModeStandalone =
    overrides.displayModeStandalone ?? detectStandaloneFromMatchMedia();
  const navigatorStandalone =
    overrides.navigatorStandalone ??
    (nav ? (nav as Navigator & { standalone?: boolean }).standalone === true : false);

  return {
    isSecureContext,
    protocol,
    isIOS,
    isAndroid,
    isMobile,
    isSafari,
    isInAppWebView,
    inAppName,
    isStandalonePwa: displayModeStandalone || navigatorStandalone,
    hasMediaDevices: overrides.hasMediaDevices ?? detectMediaDevices(),
    hasAudioWorklet: overrides.hasAudioWorklet ?? detectAudioWorklet(),
    hasWakeLock: overrides.hasWakeLock ?? detectWakeLock(),
  };
}

function readErrorNameAndMessage(error: unknown): {
  name: string;
  message: string;
} {
  if (error && typeof error === 'object') {
    const record = error as { name?: unknown; message?: unknown };
    return {
      name: typeof record.name === 'string' ? record.name : '',
      message: typeof record.message === 'string' ? record.message : '',
    };
  }
  if (typeof error === 'string') {
    return { name: error, message: error };
  }
  return { name: '', message: '' };
}

function permissionHint(env: MobileEnvironmentInfo): string {
  if (env.isAndroid) {
    return 'Android Chrome：点击地址栏左侧的锁图标/设置 → 网站权限 → 麦克风 → 允许，然后刷新页面重试。';
  }
  if (env.isIOS) {
    return 'iOS Safari：点击地址栏左侧的“大小/设置” → 网站设置 → 麦克风 → 允许，并确认系统设置中 Safari 麦克风已开启。';
  }
  return '桌面浏览器：点击地址栏左侧的锁图标/站点信息 → 麦克风权限 → 允许，并检查系统隐私设置中的麦克风权限。';
}

export function classifyMicrophoneError(
  error: unknown,
  env: MobileEnvironmentInfo,
): MicrophoneErrorDetail {
  if (
    !env.isSecureContext ||
    env.protocol === 'file:' ||
    env.protocol === 'content:'
  ) {
    return {
      code: 'insecure-context',
      title: '需要安全连接 (HTTPS)',
      message:
        '当前页面不是安全上下文。手机浏览器在打开本地 file:// 或 content:// 文件时会禁止访问麦克风，必须通过 HTTPS 网址访问。',
      hint: '请部署到 HTTPS 网址后重新打开；如需临时验证算法，可开启 Debug Tone（调试音）模式。',
    };
  }

  if (env.isInAppWebView) {
    const appLabel = env.inAppName ?? 'App 内置浏览器';
    const openTarget = env.isIOS ? 'Safari' : 'Chrome';
    return {
      code: 'in-app-webview',
      title: `${appLabel}暂不支持麦克风`,
      message: `${appLabel}限制了网页录音权限，无法直接调用麦克风。`,
      hint: `请点击右上角菜单按钮，选择“在${openTarget}中打开”（iOS 选择 Safari，Android 选择 Chrome 或系统浏览器）后再重试。`,
    };
  }

  if (!env.hasMediaDevices) {
    return {
      code: 'unsupported',
      title: '当前浏览器不支持麦克风录音',
      message: '未检测到 navigator.mediaDevices.getUserMedia 接口。',
      hint: '请升级到最新版 Safari / Chrome 浏览器；如需临时验证，可使用 Debug Tone（调试音）模式。',
    };
  }

  const { name, message } = readErrorNameAndMessage(error);
  const lowerName = name.toLowerCase();
  const lowerMessage = message.toLowerCase();

  const isPermissionError =
    lowerName === 'notallowederror' ||
    lowerName === 'permissiondeniederror' ||
    lowerName === 'securityerror' ||
    /permission dismissed|permission denied|not allowed/.test(lowerMessage);

  if (isPermissionError) {
    return {
      code: 'permission-denied',
      title: '麦克风权限被拒绝',
      message: '浏览器或系统拒绝了麦克风访问权限。',
      hint: permissionHint(env),
    };
  }

  const isNotFound =
    lowerName === 'notfounderror' ||
    lowerName === 'devicesnotfounderror' ||
    /requested device not found|no microphone|device not found/.test(
      lowerMessage,
    );

  if (isNotFound) {
    return {
      code: 'no-device',
      title: '未检测到可用麦克风',
      message: '设备上没有找到可用的音频输入设备。',
      hint: '请检查麦克风是否已连接，或确认系统已授予浏览器麦克风权限后重试。',
    };
  }

  const isBusy =
    lowerName === 'notreadableerror' ||
    lowerName === 'trackstarterror' ||
    lowerName === 'aborterror' ||
    /could not start audio source|device in use|failed to allocate/.test(
      lowerMessage,
    );

  if (isBusy) {
    return {
      code: 'device-busy',
      title: '麦克风被其他应用占用',
      message: '无法启动音频采集，麦克风可能正被其他应用或标签页占用。',
      hint: '请关闭正在使用麦克风的其他应用或标签页，然后重新点击开始。',
    };
  }

  if (
    lowerName === 'overconstrainederror' ||
    lowerName === 'constrainterror'
  ) {
    return {
      code: 'overconstrained',
      title: '麦克风参数不兼容',
      message: '当前输入设备不支持所请求的音频约束参数。',
      hint: '请切换到系统默认麦克风或更换输入设备后重试。',
    };
  }

  return {
    code: 'unknown',
    title: '麦克风启动失败',
    message: message || '启动麦克风时发生未知错误。',
    hint: '请刷新页面重试；若问题持续，请检查浏览器麦克风权限或切换浏览器。',
  };
}

export function buildRawAudioConstraints(
  deviceId?: string,
): MediaStreamConstraints {
  const audio: MediaTrackConstraints = {
    ...(deviceId && deviceId !== 'default'
      ? { deviceId: { exact: deviceId } }
      : {}),
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: false,
  };

  return {
    audio,
    video: false,
  };
}
