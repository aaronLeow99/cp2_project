// Expo config plugin: Google's file for push (A1.21, docs/plans/a1.md section 4).
//
// `google-services.json` stays outside the repository. Its place is GATHERX_GOOGLE_SERVICES_FILE, or else
// ~/gatherx-secrets/google-services.json. `expo prebuild` copies it into the generated, git-ignored android/ folder and
// turns on Google's Gradle plugin, which reads it. Without the file everything else still works: a debug build runs
// without push, and a release build is refused (with-release-build.js).
//
// Expo's own `android.googleServicesFile` is not used: it would write this computer's folder into the app's config,
// which is in the APK.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { AndroidConfig, WarningAggregator, withAppBuildGradle, withDangerousMod, withProjectBuildGradle } = require("expo/config-plugins");

const { applyPlugin, setClassPath, setGoogleServicesFile } = AndroidConfig.GoogleServices;

const VARIABLE = "GATHERX_GOOGLE_SERVICES_FILE";

/** The file's place, or null when it is not there. A place that was set by hand must be right. */
function googleServicesFile(env = process.env, home = os.homedir()) {
  const chosen = env[VARIABLE];
  const file = chosen ? path.resolve(chosen) : path.join(home, "gatherx-secrets", "google-services.json");
  if (fs.existsSync(file)) return file;
  if (chosen) throw new Error(`with-google-services: the file named by ${VARIABLE} does not exist`);
  return null;
}

function withGoogleServices(config) {
  const file = googleServicesFile();
  if (!file) {
    WarningAggregator.addWarningAndroid("with-google-services", `google-services.json was not found, so this build has no push. Set ${VARIABLE} to its path.`);
    return config;
  }
  const withFile = { android: { googleServicesFile: file } };
  config = withProjectBuildGradle(config, (mod) => {
    mod.modResults.contents = setClassPath(withFile, mod.modResults.contents);
    return mod;
  });
  config = withAppBuildGradle(config, (mod) => {
    mod.modResults.contents = applyPlugin(withFile, mod.modResults.contents);
    return mod;
  });
  return withDangerousMod(config, [
    "android",
    async (mod) => {
      await setGoogleServicesFile(withFile, mod.modRequest.projectRoot);
      return mod;
    },
  ]);
}

module.exports = withGoogleServices;
module.exports.googleServicesFile = googleServicesFile;
module.exports.VARIABLE = VARIABLE;
