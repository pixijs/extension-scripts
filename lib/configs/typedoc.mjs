import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { extensionConfig } from '../extensionConfig.mjs';

const themePath = fileURLToPath(new URL('../typedoc/', import.meta.url));
const docsPath = path.resolve(extensionConfig.docsDestination);

// Convert the package's repository into a link (e.g., "git+https://github.com/pixijs/sound.git")
const repository = extensionConfig.docsRepository.replace(/^git\+/, '').replace(/\.git$/, '');

export default {
    name: extensionConfig.docsName,
    entryPoints: [path.resolve(extensionConfig.source)],
    tsconfig: path.resolve(extensionConfig.tsconfig),
    readme: path.resolve(extensionConfig.docsIndex),
    outputs: [
        { name: 'html', path: docsPath },
        // After the HTML, as that empties the folder. The plugin then moves these files next to the HTML.
        {
            name: 'markdown',
            path: path.join(docsPath, '_markdown'),
            options: { hidePageHeader: true, hideBreadcrumbs: true },
        },
    ],
    plugin: [
        fileURLToPath(import.meta.resolve('typedoc-plugin-markdown')),
        fileURLToPath(new URL('../typedoc/plugin.mjs', import.meta.url)),
    ],
    router: 'flat',
    excludePrivate: true,
    excludeInternal: true,
    excludeExternals: true,
    disableSources: true,
    customCss: path.join(themePath, 'theme.css'),
    favicon: path.join(themePath, 'favicon.svg'),
    lightHighlightTheme: 'github-light-default',
    darkHighlightTheme: 'github-dark-default',
    customFooterHtml: extensionConfig.docsCopyright,
    hideGenerator: true,
    navigationLinks: (/^https?:/).test(repository) ? { GitHub: repository } : {},
    validation: {
        notExported: false,
        invalidLink: true,
        rewrittenLink: true,
        notDocumented: false,
    },
};
