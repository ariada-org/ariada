// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/health.js` and `dist/health.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

import { createServer, type Server } from 'node:http';

import { ConfigurationError } from './errors.js';

export function parsePort(value: string | undefined): number {
    const parsed = Number(value ?? '10000');
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65_535) {
        throw new ConfigurationError('PORT must be an integer from 1 through 65535', { value });
    }
    return parsed;
}

export async function startHealthServer(port: number): Promise<Server> {
    const server = createServer((request, response) => {
        if (request.method === 'GET' && request.url === '/healthz') {
            response.writeHead(200, {
                'Cache-Control': 'no-store',
                'Content-Type': 'application/json; charset=utf-8',
            });
            response.end('{"status":"ok","service":"render-ariada"}\n');
            return;
        }
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        response.end('Not found\n');
    });
    await new Promise<void>((resolveListen, rejectListen) => {
        server.once('error', rejectListen);
        server.listen(port, '0.0.0.0', () => {
            server.off('error', rejectListen);
            resolveListen();
        });
    });
    return server;
}
