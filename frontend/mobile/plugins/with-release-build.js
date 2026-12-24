// Expo config plugin: the release build (A1.08, docs/plans/a1.md section 9).
//
// Appends one block to the generated android/app/build.gradle:
//  - The release APK is signed with the owner's key. Its file, passwords and alias come from the
//    owner's ~/.gradle/gradle.properties; this repository holds only the names of the four
//    properties. A release is never signed with the debug key.
//  - A release build stops before it starts when a property is missing, the key file does not exist,
//    or EXPO_PUBLIC_API_URL is not an https address. The address must be set in the terminal: Expo
//    prefers that over an .env file, so the address checked here is the one in the app.
// Messages name the properties and never print their values. Debug builds are not affected.
//
// In gradle.properties a backslash is an escape: write the file's path with forward slashes.
const { withAppBuildGradle } = require("expo/config-plugins");

const MARKER = "// gatherx: release signing and address (plugins/with-release-build.js)";

const PROPERTIES = {
  storeFile: "GATHERX_RELEASE_STORE_FILE",
  storePassword: "GATHERX_RELEASE_STORE_PASSWORD",
  keyAlias: "GATHERX_RELEASE_KEY_ALIAS",
  keyPassword: "GATHERX_RELEASE_KEY_PASSWORD",
};

const BLOCK = `
${MARKER}
def gatherxKey = [
${Object.entries(PROPERTIES).map(([field, name]) => `  ${field}: findProperty("${name}"),`).join("\n")}
]
def gatherxMissing = [${Object.entries(PROPERTIES).map(([field, name]) => `${field}: "${name}"`).join(", ")}].findAll { !gatherxKey[it.key] }.values()
def gatherxStore = gatherxMissing.isEmpty() ? file(gatherxKey.storeFile) : null
android {
  if (gatherxMissing.isEmpty()) {
    signingConfigs {
      release {
        storeFile gatherxStore
        storePassword gatherxKey.storePassword
        keyAlias gatherxKey.keyAlias
        keyPassword gatherxKey.keyPassword
      }
    }
  }
  buildTypes {
    release {
      signingConfig gatherxMissing.isEmpty() ? signingConfigs.release : null
    }
  }
}
gradle.taskGraph.whenReady { graph ->
  def releasing = graph.allTasks.any { it.project == project && it.name ==~ /(pre|assemble|bundle|package|install|createBundle)Release.*/ }
  if (!releasing) return
  def problems = []
  if (!((System.getenv("EXPO_PUBLIC_API_URL") ?: "") ==~ /https:\\/\\/[^\\/\\s]+/)) {
    problems << "EXPO_PUBLIC_API_URL must be set in this terminal to the server's https address, without a path or a slash at the end"
  }
  if (!gatherxMissing.isEmpty()) {
    problems << "missing in the user's gradle.properties: " + gatherxMissing.join(", ")
  } else if (!gatherxStore.isFile()) {
    problems << "the file named by ${PROPERTIES.storeFile} does not exist (write its path with forward slashes)"
  }
  if (!problems.isEmpty()) throw new GradleException("GatherX release build refused:\\n - " + problems.join("\\n - "))
}
`;

/** Appends the block once. Pure, so tests can call it without Expo. */
function addReleaseBuild(contents) {
  if (contents.includes(MARKER)) return contents;
  return `${contents.trimEnd()}\n${BLOCK}`;
}

function withReleaseBuild(config) {
  return withAppBuildGradle(config, (mod) => {
    if (mod.modResults.language !== "groovy") {
      throw new Error("with-release-build: expected a Groovy android/app/build.gradle");
    }
    mod.modResults.contents = addReleaseBuild(mod.modResults.contents);
    return mod;
  });
}

module.exports = withReleaseBuild;
module.exports.addReleaseBuild = addReleaseBuild;
module.exports.MARKER = MARKER;
module.exports.PROPERTIES = PROPERTIES;
