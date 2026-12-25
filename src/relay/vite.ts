import type { Plugin } from 'vite';
import { createRemoteRelay } from './index.js';

/** Add to Vite plugins for both development and a built-deck preview server. */
export function remoteControlPlugin(options: { publicHost?: string } = {}): Plugin {
  const install = (server: {
    middlewares: { use: (handler: ReturnType<typeof createRemoteRelay>['middleware']) => unknown };
    httpServer: { once: (event: 'close', callback: () => void) => unknown } | null;
  }) => {
    const relay = createRemoteRelay(options);
    server.middlewares.use(relay.middleware);
    server.httpServer?.once('close', relay.destroy);
  };
  return {
    name: 'explanim-remote-control',
    configureServer: install,
    configurePreviewServer: install,
  };
}
