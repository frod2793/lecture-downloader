export async function resolve(specifier, context, nextResolve) {
    if (specifier === 'electron') {
        return {
            url: new URL('./mock-electron.mjs', import.meta.url).href,
            shortCircuit: true,
        };
    }
    if (specifier.endsWith('.css')) {
        return {
            url: new URL('./empty.mjs', import.meta.url).href,
            shortCircuit: true,
        };
    }
    try {
        return await nextResolve(specifier, context);
    } catch (err) {
        if (specifier.startsWith('.') || specifier.startsWith('/')) {
            for (const ext of ['.ts', '.js', '/index.ts', '/index.js']) {
                try {
                    return await nextResolve(specifier + ext, context);
                } catch {}
            }
        }
        throw err;
    }
}
