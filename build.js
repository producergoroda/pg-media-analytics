import {build} from 'esbuild';
import {copyFile} from 'node:fs/promises';
// Import only the transport, excluding the optional Bridge QA recorder.
await build({stdin:{contents:`import {createVKBridge} from "./node_modules/@vkontakte/vk-bridge/src/bridge.ts";
import pkg from "./node_modules/@vkontakte/vk-bridge/package.json";
window.vkBridge=createVKBridge(pkg.version);`,resolveDir:process.cwd()},bundle:true,minify:true,outfile:'web/bridge.js'});
await copyFile('node_modules/@vkontakte/vk-bridge/LICENSE','web/bridge-LICENSE.txt');
