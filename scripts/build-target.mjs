import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const args = process.argv.slice(2);
const target = args[0] === 'admin' ? 'admin' : args[0] === 'demo' ? 'demo' : 'client';
const shouldSync = args.includes('--sync');

const isAdmin = target === 'admin';
const isDemo = target === 'demo';
const appId = isAdmin
  ? 'com.barbershopstyle.admin'
  : isDemo
    ? 'com.barbershopstyle.demo'
    : 'com.barbershopstyle.app';
const appName = isAdmin
  ? 'Barbershopstyle Admin'
  : isDemo
    ? 'Barbershopstyle Demo'
    : 'Barbershopstyle';

const env = {
  ...process.env,
  VITE_ADMIN_APP: isAdmin ? 'true' : 'false',
  VITE_DEMO_MODE: isDemo ? 'true' : 'false',
  CAP_APP_TARGET: target,
};

function runBin(bin, binArgs) {
  const isWin = process.platform === 'win32';
  const executable = path.join(rootDir, 'node_modules', '.bin', isWin ? `${bin}.cmd` : bin);
  const res = spawnSync(executable, binArgs, {
    cwd: rootDir,
    env,
    stdio: 'inherit',
    shell: isWin,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function writeCapacitorConfig() {
  const capConfig = {
    appId,
    appName,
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
  fs.writeFileSync(
    path.join(rootDir, 'capacitor.config.json'),
    `${JSON.stringify(capConfig, null, 2)}\n`,
    'utf8',
  );
}

console.log(
  `[Barbershopstyle] Building target="${target}" (${appId} · VITE_ADMIN_APP=${env.VITE_ADMIN_APP} · VITE_DEMO_MODE=${env.VITE_DEMO_MODE})`,
);
if (shouldSync && !env.VITE_API_BASE_URL) {
  console.warn(
    `[Barbershopstyle] WARNING: VITE_API_BASE_URL is not set. Native Android APK (${appId}) email endpoints (/api/*) require a hosted backend URL.`,
  );
}
if (shouldSync && !isAdmin && !env.VITE_PUBLIC_APP_URL) {
  console.warn(
    `[Barbershopstyle] WARNING: VITE_PUBLIC_APP_URL is not set. 1-hour reminder links from Android APK will omit confirmation deep-link URLs until configured.`,
  );
}
runBin('vite', ['build']);

if (shouldSync) {
  writeCapacitorConfig();

  const androidDir = path.join(rootDir, 'android');
  if (!fs.existsSync(androidDir)) {
    console.log('[Barbershopstyle] Adding Android platform with Capacitor...');
    runBin('cap', ['add', 'android']);
  }

  // Keep Android applicationId and app_name strictly synced with the selected APK target
  const gradlePath = path.join(androidDir, 'app', 'build.gradle');
  if (fs.existsSync(gradlePath)) {
    const original = fs.readFileSync(gradlePath, 'utf8');
    const updated = original.replace(
      /applicationId\s+"[^"]+"/,
      `applicationId "${appId}"`,
    );
    if (updated !== original) {
      fs.writeFileSync(gradlePath, updated, 'utf8');
    }
  }

  const stringsXmlPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
  if (fs.existsSync(stringsXmlPath)) {
    const original = fs.readFileSync(stringsXmlPath, 'utf8');
    const updated = original
      .replace(/<string name="app_name">[^<]*<\/string>/, `<string name="app_name">${appName}</string>`)
      .replace(/<string name="title_activity_main">[^<]*<\/string>/, `<string name="title_activity_main">${appName}</string>`)
      .replace(/<string name="package_name">[^<]*<\/string>/, `<string name="package_name">${appId}</string>`)
      .replace(/<string name="custom_url_scheme">[^<]*<\/string>/, `<string name="custom_url_scheme">${appId}</string>`);
    if (updated !== original) {
      fs.writeFileSync(stringsXmlPath, updated, 'utf8');
    }
  }

  console.log(`[Barbershopstyle] Syncing Capacitor Android project for ${appId}...`);
  runBin('cap', ['sync', 'android']);
  console.log(`[Barbershopstyle] Ready! Open Android Studio or run: cd android && ./gradlew assembleDebug (APK for ${appId})`);
}
