// Expo config plugin: short CMake staging directories for local Windows builds (A1.00).
//
// React Native's CMake and Ninja steps build object paths from the full source path, which
// exceeds Windows' 260-character limit under the pnpm layout (docs/plans/a1.md section 10).
// On Windows this plugin adds a block to the generated android/settings.gradle that moves every
// Android module's CMake staging directory to <repository root>/.cxx/<8-character hash>.
// The hook is registered in settings.gradle (gradle.beforeProject) because the root build.gradle
// runs too late: Expo's root plugin has already evaluated some modules by then.
// The folder is git-ignored (`.cxx/`). On other platforms the project is left unchanged.
const { withSettingsGradle } = require("expo/config-plugins");

const MARKER = "// gatherx: short CMake staging directory (plugins/with-short-cmake-staging.js)";

const BLOCK = `
${MARKER}
if (System.getProperty("os.name").toLowerCase().contains("windows")) {
  def gatherxCxxRoot = new File(settingsDir, "../../../.cxx").canonicalFile
  gradle.beforeProject { sub ->
    ["com.android.application", "com.android.library"].each { pluginId ->
      sub.plugins.withId(pluginId) {
        def digest = java.security.MessageDigest.getInstance("SHA-1").digest(sub.path.getBytes("UTF-8"))
        def shortName = digest.encodeHex().toString().substring(0, 8)
        sub.android.externalNativeBuild.cmake.buildStagingDirectory = new File(gatherxCxxRoot, shortName)
      }
    }
  }
}
`;

/** Appends the block once. Pure, so tests can call it without Expo. */
function addShortCmakeStaging(contents) {
  if (contents.includes(MARKER)) return contents;
  return `${contents.trimEnd()}\n${BLOCK}`;
}

function withShortCmakeStaging(config, { platform = process.platform } = {}) {
  if (platform !== "win32") return config;
  return withSettingsGradle(config, (mod) => {
    if (mod.modResults.language !== "groovy") {
      throw new Error("with-short-cmake-staging: expected a Groovy android/settings.gradle");
    }
    mod.modResults.contents = addShortCmakeStaging(mod.modResults.contents);
    return mod;
  });
}

module.exports = withShortCmakeStaging;
module.exports.addShortCmakeStaging = addShortCmakeStaging;
module.exports.MARKER = MARKER;
