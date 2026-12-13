// SPDX-FileCopyrightText: 2026 Agonist Development AB
// SPDX-License-Identifier: EUPL-1.2
//
// Recovered from `dist/kit.js` and `dist/kit.d.ts`. The source this was
// built from was never committed; the compiled output is `tsc` with the types
// stripped, so the shapes come back from the declaration file and the bodies
// are the compiled ones.

export const KIT_HOST_SUFFIXES = ['kit.com', 'kit.page', 'ck.page'] as const;

export type KitSurface = 'landing-page' | 'newsletter-page' | 'custom-domain-page' | 'broadcast-export';

export interface KitRecipeDefinition {
    readonly id: 'kit-landing-newsletter';
    readonly platform: 'Kit';
    readonly modes: readonly ['url', 'html-export'];
    readonly hostedSuffixes: typeof KIT_HOST_SUFFIXES;
}

export const KIT_RECIPE: KitRecipeDefinition = Object.freeze({
    id: 'kit-landing-newsletter',
    platform: 'Kit',
    modes: ['url', 'html-export'],
    hostedSuffixes: KIT_HOST_SUFFIXES,
} as const);

export interface ClassifiedKitUrl {
    readonly url: URL;
    readonly surface: Exclude<KitSurface, 'broadcast-export'>;
    readonly hostedByKit: boolean;
}

export class KitTargetError extends TypeError {
    constructor(message: string) {
        super(message);
        this.name = 'KitTargetError';
    }
}

const CONTROL_PLANE_HOSTS = new Set([
    'api.kit.com',
    'app.kit.com',
    'developers.kit.com',
    'help.kit.com',
    'kit.com',
    'www.kit.com',
]);

function isHostedKitHostname(hostname: string): boolean {
    return KIT_HOST_SUFFIXES.some((suffix) => hostname.endsWith(`.${suffix}`));
}

export function classifyKitUrl(input: string | URL, allowCustomDomain = false): ClassifiedKitUrl {
    let url: URL;
    try {
        url = input instanceof URL ? new URL(input.href) : new URL(input);
    }
    catch {
        throw new KitTargetError('Kit URL must be an absolute http(s) URL.');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new KitTargetError('Kit URL must use http or https.');
    }
    if (url.username !== '' || url.password !== '') {
        throw new KitTargetError('Kit URL must not contain credentials.');
    }
    const hostname = url.hostname.toLowerCase();
    if (CONTROL_PLANE_HOSTS.has(hostname)) {
        throw new KitTargetError(`${hostname} is a Kit control/help/marketing host, not a creator page.`);
    }
    const hostedByKit = isHostedKitHostname(hostname);
    if (!hostedByKit && !allowCustomDomain) {
        throw new KitTargetError(`${hostname} is not a recognized Kit host; pass --allow-custom-domain only after confirming Kit serves it.`);
    }
    const newsletterPath = /^\/(?:posts|profile)(?:\/|$)/u.test(url.pathname);
    return {
        url,
        surface: hostedByKit ? (newsletterPath ? 'newsletter-page' : 'landing-page') : 'custom-domain-page',
        hostedByKit,
    };
}
