import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SplashScreen } from '@capacitor/splash-screen';

let initialized = false;

/**
 * Inicializa comportamientos nativos en Android (barra de estado, splash y botón Atrás).
 * En navegadores web no realiza ninguna acción.
 */
export function initNativeAndroid(): void {
  if (initialized || !Capacitor.isNativePlatform()) {
    return;
  }
  initialized = true;

  if (Capacitor.getPlatform() === 'android') {
    document.documentElement.classList.add('capacitor-android');

    StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    StatusBar.setBackgroundColor({ color: '#0A1F44' }).catch(() => {});

    CapApp.addListener('backButton', ({ canGoBack }) => {
      const path = window.location.pathname;
      const isRootRoute = path === '/' || path === '/login';
      if (canGoBack && !isRootRoute) {
        window.history.back();
      } else {
        CapApp.exitApp();
      }
    }).catch(() => {});
  }

  requestAnimationFrame(() => {
    setTimeout(() => {
      SplashScreen.hide({ fadeOutDuration: 250 }).catch(() => {});
    }, 150);
  });
}
