const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const rootDir = path.resolve(__dirname, '..');
const androidDir = path.join(rootDir, 'android');
const skipWeb = process.argv.includes('--skip-web');

function detectJavaHome() {
  if (process.env.JAVA_HOME && fs.existsSync(path.join(process.env.JAVA_HOME, 'bin', 'java.exe'))) {
    return process.env.JAVA_HOME;
  }
  const jdksDir = path.join(os.homedir(), '.jdks');
  if (fs.existsSync(jdksDir)) {
    const entries = fs
      .readdirSync(jdksDir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && fs.existsSync(path.join(jdksDir, d.name, 'bin', 'java.exe')))
      .map((d) => d.name)
      .sort()
      .reverse();
    if (entries.length > 0) {
      return path.join(jdksDir, entries[0]);
    }
  }
  return process.env.JAVA_HOME || '';
}

function detectAndroidHome() {
  if (process.env.ANDROID_HOME && fs.existsSync(process.env.ANDROID_HOME)) {
    return process.env.ANDROID_HOME;
  }
  const candidates = [
    'D:\\AndroidSDK',
    path.join(process.env.LOCALAPPDATA || '', 'Android', 'Sdk'),
  ];
  for (const dir of candidates) {
    if (dir && fs.existsSync(dir)) return dir;
  }
  return '';
}

function run(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    stdio: 'inherit',
    shell: true,
    ...opts,
  });
  if (res.status !== 0) {
    process.exit(res.status || 1);
  }
}

const javaHome = detectJavaHome();
const androidHome = detectAndroidHome();
if (!javaHome) {
  console.error('Error: No se encontro JDK 21. Configura JAVA_HOME.');
  process.exit(1);
}

const env = {
  ...process.env,
  JAVA_HOME: javaHome,
  ANDROID_HOME: androidHome,
  ANDROID_SDK_ROOT: androidHome,
  PATH: `${path.join(javaHome, 'bin')}${path.delimiter}${process.env.PATH || ''}`,
};

console.log(`JAVA_HOME=${javaHome}`);
console.log(`ANDROID_HOME=${androidHome}`);

if (!skipWeb) {
  console.log('\n[1/4] Compilando aplicacion web (Vite)...');
  run('npm.cmd', ['run', 'build'], { cwd: rootDir, env });
}

console.log('\n[2/4] Sincronizando assets con Capacitor Android...');
run('npx.cmd', ['cap', 'sync', 'android'], { cwd: rootDir, env });

console.log('\n[3/4] Compilando APK y AAB firmados de produccion (Gradle)...');
const gradlew = process.platform === 'win32' ? 'gradlew.bat' : './gradlew';
run(gradlew, ['assembleRelease', 'bundleRelease'], { cwd: androidDir, env });

console.log('\n[4/4] Copiando binarios finales a releases/...');
const releaseDir = path.join(rootDir, 'releases');
fs.mkdirSync(releaseDir, { recursive: true });

const buildGradle = fs.readFileSync(path.join(androidDir, 'app', 'build.gradle'), 'utf8');
const match = buildGradle.match(/versionName\s+"([^"]+)"/);
const version = match ? match[1] : '1.0.0';

const apkSrc = path.join(androidDir, 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
const aabSrc = path.join(androidDir, 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
const apkDst = path.join(releaseDir, `TransporteRoyal-v${version}-release.apk`);
const aabDst = path.join(releaseDir, `TransporteRoyal-v${version}-release.aab`);

fs.copyFileSync(apkSrc, apkDst);
fs.copyFileSync(aabSrc, aabDst);

console.log('\nCompilacion completada con exito:');
console.log(`  APK (instalar en Android): ${apkDst}`);
console.log(`  AAB (subir a Google Play): ${aabDst}`);
