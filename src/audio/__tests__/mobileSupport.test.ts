import { describe, expect, it } from 'vitest';
import type { MobileEnvironmentInfo } from '@shared/types';
import {
  buildRawAudioConstraints,
  classifyMicrophoneError,
  detectMobileEnvironment,
} from '../mobileSupport';

const IPHONE_SAFARI_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';

const IPADOS_SAFARI_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

const ANDROID_CHROME_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36';

const WECHAT_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.48(0x18003030) NetType/WIFI Language/zh_CN';

const ANDROID_WEBVIEW_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.004; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/123.0.0.0 Mobile Safari/537.36';

function makeEnv(
  patch: Partial<MobileEnvironmentInfo> = {},
): MobileEnvironmentInfo {
  return {
    ...detectMobileEnvironment({
      userAgent: ANDROID_CHROME_UA,
      protocol: 'https:',
      isSecureContext: true,
      hasMediaDevices: true,
    }),
    ...patch,
  };
}

describe('detectMobileEnvironment', () => {
  it('detects iPhone Safari', () => {
    const env = detectMobileEnvironment({
      userAgent: IPHONE_SAFARI_UA,
      maxTouchPoints: 5,
      protocol: 'https:',
      isSecureContext: true,
    });

    expect(env.isIOS).toBe(true);
    expect(env.isAndroid).toBe(false);
    expect(env.isMobile).toBe(true);
    expect(env.isSafari).toBe(true);
    expect(env.isInAppWebView).toBe(false);
    expect(env.inAppName).toBeNull();
  });

  it('detects iPadOS Safari via Macintosh UA with maxTouchPoints > 1', () => {
    const env = detectMobileEnvironment({
      userAgent: IPADOS_SAFARI_UA,
      maxTouchPoints: 5,
      protocol: 'https:',
      isSecureContext: true,
    });

    expect(env.isIOS).toBe(true);
    expect(env.isMobile).toBe(true);
    expect(env.isSafari).toBe(true);

    const nonTouchMac = detectMobileEnvironment({
      userAgent: IPADOS_SAFARI_UA,
      maxTouchPoints: 0,
    });
    expect(nonTouchMac.isIOS).toBe(false);
    expect(nonTouchMac.isMobile).toBe(false);
  });

  it('detects Android Chrome', () => {
    const env = detectMobileEnvironment({
      userAgent: ANDROID_CHROME_UA,
      maxTouchPoints: 5,
      protocol: 'https:',
      isSecureContext: true,
    });

    expect(env.isAndroid).toBe(true);
    expect(env.isIOS).toBe(false);
    expect(env.isMobile).toBe(true);
    expect(env.isSafari).toBe(false);
    expect(env.isInAppWebView).toBe(false);
    expect(env.inAppName).toBeNull();
  });

  it('detects WeChat in-app WebView', () => {
    const env = detectMobileEnvironment({
      userAgent: WECHAT_UA,
      maxTouchPoints: 5,
      protocol: 'https:',
      isSecureContext: true,
    });

    expect(env.isInAppWebView).toBe(true);
    expect(env.inAppName).toBe('微信内置浏览器');
    expect(env.isIOS).toBe(true);
  });

  it('detects generic Android WebView via "wv" token', () => {
    const env = detectMobileEnvironment({
      userAgent: ANDROID_WEBVIEW_UA,
      maxTouchPoints: 5,
      protocol: 'https:',
      isSecureContext: true,
    });

    expect(env.isAndroid).toBe(true);
    expect(env.isInAppWebView).toBe(true);
    expect(env.inAppName).toBe('App 内置浏览器');
  });

  it('detects standalone PWA via display-mode or navigator.standalone', () => {
    const viaDisplayMode = detectMobileEnvironment({
      userAgent: IPHONE_SAFARI_UA,
      displayModeStandalone: true,
      navigatorStandalone: false,
    });
    expect(viaDisplayMode.isStandalonePwa).toBe(true);

    const viaNavigator = detectMobileEnvironment({
      userAgent: IPHONE_SAFARI_UA,
      displayModeStandalone: false,
      navigatorStandalone: true,
    });
    expect(viaNavigator.isStandalonePwa).toBe(true);

    const browserTab = detectMobileEnvironment({
      userAgent: IPHONE_SAFARI_UA,
      displayModeStandalone: false,
      navigatorStandalone: false,
    });
    expect(browserTab.isStandalonePwa).toBe(false);
  });

  it('marks file: and content: origins as insecure contexts', () => {
    const fileEnv = detectMobileEnvironment({
      userAgent: ANDROID_CHROME_UA,
      protocol: 'file:',
    });
    expect(fileEnv.protocol).toBe('file:');
    expect(fileEnv.isSecureContext).toBe(false);

    const contentEnv = detectMobileEnvironment({
      userAgent: ANDROID_CHROME_UA,
      protocol: 'content:',
    });
    expect(contentEnv.protocol).toBe('content:');
    expect(contentEnv.isSecureContext).toBe(false);
  });

  it('is safe in Node when browser globals are absent', () => {
    const env = detectMobileEnvironment();
    expect(env.isMobile).toBe(false);
    expect(env.isInAppWebView).toBe(false);
    expect(env.inAppName).toBeNull();
  });
});

describe('classifyMicrophoneError', () => {
  it('classifies insecure file:// and content:// contexts', () => {
    const fileEnv = makeEnv({
      protocol: 'file:',
      isSecureContext: false,
      isAndroid: true,
      isMobile: true,
    });
    const fileErr = classifyMicrophoneError(
      new DOMException('Permission denied', 'NotAllowedError'),
      fileEnv,
    );
    expect(fileErr.code).toBe('insecure-context');
    expect(fileErr.title).toContain('HTTPS');
    expect(fileErr.message).toMatch(/file:\/\//);
    expect(fileErr.hint).toMatch(/HTTPS/);
    expect(fileErr.hint).toMatch(/Debug Tone|调试音/);

    const contentEnv = makeEnv({
      protocol: 'content:',
      isSecureContext: true,
    });
    const contentErr = classifyMicrophoneError(
      new Error('should not matter'),
      contentEnv,
    );
    expect(contentErr.code).toBe('insecure-context');
    expect(contentErr.message).toMatch(/content:\/\//);
  });

  it('classifies in-app WebViews before other errors', () => {
    const wechatEnv = detectMobileEnvironment({
      userAgent: WECHAT_UA,
      protocol: 'https:',
      isSecureContext: true,
      hasMediaDevices: true,
    });
    const wechatErr = classifyMicrophoneError(
      new DOMException('Permission denied', 'NotAllowedError'),
      wechatEnv,
    );
    expect(wechatErr.code).toBe('in-app-webview');
    expect(wechatErr.title).toContain('微信内置浏览器');
    expect(wechatErr.hint).toContain('Safari');

    const androidWvEnv = makeEnv({
      isAndroid: true,
      isMobile: true,
      isInAppWebView: true,
      inAppName: 'App 内置浏览器',
    });
    const androidErr = classifyMicrophoneError(
      new DOMException('Permission denied', 'NotAllowedError'),
      androidWvEnv,
    );
    expect(androidErr.code).toBe('in-app-webview');
    expect(androidErr.hint).toContain('Chrome');
  });

  it('classifies Android Chrome NotAllowedError with Android permission hint', () => {
    const env = makeEnv({ isAndroid: true, isMobile: true });
    const detail = classifyMicrophoneError(
      new DOMException('Permission denied', 'NotAllowedError'),
      env,
    );

    expect(detail.code).toBe('permission-denied');
    expect(detail.hint).toContain('Android Chrome');
    expect(detail.hint).toMatch(/锁图标/);
    expect(detail.hint).toMatch(/网站权限/);
    expect(detail.hint).toMatch(/麦克风/);
    expect(detail.hint).toMatch(/允许/);
  });

  it('classifies iOS Safari NotAllowedError with iOS permission hint', () => {
    const env = makeEnv({
      isIOS: true,
      isMobile: true,
      isSafari: true,
      isAndroid: false,
    });
    const detail = classifyMicrophoneError(
      new DOMException('Permission denied', 'PermissionDeniedError'),
      env,
    );

    expect(detail.code).toBe('permission-denied');
    expect(detail.hint).toContain('Safari');
    expect(detail.hint).toMatch(/大小\/设置/);
    expect(detail.hint).toMatch(/网站设置/);
    expect(detail.hint).toMatch(/麦克风/);
    expect(detail.hint).toMatch(/系统设置/);
  });

  it('maps SecurityError to permission-denied', () => {
    const detail = classifyMicrophoneError(
      new DOMException('Blocked', 'SecurityError'),
      makeEnv(),
    );
    expect(detail.code).toBe('permission-denied');
  });

  it('classifies NotFoundError as no-device', () => {
    const detail = classifyMicrophoneError(
      new DOMException('Requested device not found', 'NotFoundError'),
      makeEnv(),
    );
    expect(detail.code).toBe('no-device');
    expect(detail.title).toBeTruthy();
    expect(detail.hint).toBeTruthy();
  });

  it('classifies NotReadableError as device-busy', () => {
    const detail = classifyMicrophoneError(
      new DOMException('Could not start audio source', 'NotReadableError'),
      makeEnv(),
    );
    expect(detail.code).toBe('device-busy');
    expect(detail.message).toMatch(/占用/);
    expect(detail.hint).toMatch(/其他应用/);
  });

  it('classifies AbortError as device-busy', () => {
    const detail = classifyMicrophoneError(
      new DOMException('Aborted', 'AbortError'),
      makeEnv(),
    );
    expect(detail.code).toBe('device-busy');
  });

  it('classifies OverconstrainedError as overconstrained', () => {
    const detail = classifyMicrophoneError(
      new DOMException('Constraints not satisfied', 'OverconstrainedError'),
      makeEnv(),
    );
    expect(detail.code).toBe('overconstrained');
  });

  it('classifies unsupported when mediaDevices is missing', () => {
    const detail = classifyMicrophoneError(
      new Error('whatever'),
      makeEnv({ hasMediaDevices: false }),
    );
    expect(detail.code).toBe('unsupported');
  });

  it('falls back to unknown for unrecognized errors', () => {
    const detail = classifyMicrophoneError(
      new Error('something weird happened'),
      makeEnv(),
    );
    expect(detail.code).toBe('unknown');
    expect(detail.message).toContain('something weird happened');
  });
});

describe('buildRawAudioConstraints', () => {
  it('disables DSP processing for default device', () => {
    const constraints = buildRawAudioConstraints();
    const audio = constraints.audio as MediaTrackConstraints;

    expect(constraints.video).toBe(false);
    expect(audio.echoCancellation).toBe(false);
    expect(audio.noiseSuppression).toBe(false);
    expect(audio.autoGainControl).toBe(false);
    expect(audio.deviceId).toBeUndefined();
  });

  it('omits deviceId constraint when passed "default"', () => {
    const constraints = buildRawAudioConstraints('default');
    const audio = constraints.audio as MediaTrackConstraints;

    expect(audio.deviceId).toBeUndefined();
    expect(audio.echoCancellation).toBe(false);
    expect(audio.noiseSuppression).toBe(false);
    expect(audio.autoGainControl).toBe(false);
  });

  it('uses exact deviceId while still disabling DSP processing', () => {
    const constraints = buildRawAudioConstraints('mic-123');
    const audio = constraints.audio as MediaTrackConstraints;

    expect(constraints.video).toBe(false);
    expect(audio.deviceId).toEqual({ exact: 'mic-123' });
    expect(audio.echoCancellation).toBe(false);
    expect(audio.noiseSuppression).toBe(false);
    expect(audio.autoGainControl).toBe(false);
  });
});
