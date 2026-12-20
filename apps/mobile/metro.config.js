// Lets Metro bundle the shared API client that lives outside this app folder.
const path = require('path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
const shared = path.resolve(__dirname, '../../packages/api-client');

config.watchFolders = [...(config.watchFolders ?? []), shared];
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules ?? {}),
  '@linkvault/api-client': shared,
};

module.exports = config;
