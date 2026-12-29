// Adds the one setting that depends on where the app runs. Everything else is in app.json.
// A preview in Expo Go has to name Expo's own version; a real build is matched by the app's version.
module.exports = ({ config }) => ({
  ...config,
  runtimeVersion: { policy: process.env.EXPO_GO ? 'sdkVersion' : 'appVersion' },
});
