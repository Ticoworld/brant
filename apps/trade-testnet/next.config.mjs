import {createRequire} from 'node:module';
import {dirname,resolve} from 'node:path';

const require=createRequire(import.meta.url);
const connectorRequire=createRequire(require.resolve('@ckb-ccc/connector-react'));
const litReactBrowser=resolve(dirname(connectorRequire.resolve('@lit/react')),'../index.js');

export default {
  ...(process.env.R7_NEXT_DIST_DIR ? { distDir: process.env.R7_NEXT_DIST_DIR } : {}),
  allowedDevOrigins: ["127.0.0.1"],
  poweredByHeader: false,
  devIndicators: false,
  webpack(config,{isServer}){
    // The Node wrapper skips DOM property and event binding. Keep it on the
    // server, where custom elements render without a mounted DOM.
    if(!isServer)config.resolve.alias['@lit/react$']=litReactBrowser;
    return config;
  },
};
