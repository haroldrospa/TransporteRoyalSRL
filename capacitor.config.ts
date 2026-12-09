import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.transporteroyal.app',
  appName: 'Transporte Royal',
  webDir: 'dist',
  backgroundColor: '#0A1F44',
  server: {
    androidScheme: 'https',
    allowNavigation: [
      'transporteroyal.com',
      '*.transporteroyal.com',
      'transporteroyalsrl.vercel.app',
      '*.supabase.co',
    ],
  },
  android: {
    backgroundColor: '#0A1F44',
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: true,
      backgroundColor: '#0A1F44',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_INSIDE',
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      overlaysWebView: false,
      style: 'DARK',
      backgroundColor: '#0A1F44',
    },
  },
};

export default config;
