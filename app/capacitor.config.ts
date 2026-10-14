import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.pietro.printhub',
  appName: 'PrintHub',
  webDir: 'dist',
  android: {
    allowMixedContent: true
  }
};

export default config;
