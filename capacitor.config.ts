import type { CapacitorConfig } from '@capacitor/cli';

const isAdminBuild =
  process.env.CAP_APP_TARGET === 'admin' || process.env.VITE_ADMIN_APP === 'true';

const config: CapacitorConfig = {
  appId: isAdminBuild ? 'com.barbershopstyle.admin' : 'com.barbershopstyle.app',
  appName: isAdminBuild ? 'Barbershopstyle Admin' : 'Barbershopstyle',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#132B54',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    StatusBar: {
      style: 'DARK',
      backgroundColor: '#132B54',
      overlaysWebView: false,
    },
    LocalNotifications: {
      iconColor: '#C82333',
    },
  },
};

export default config;
