import fs from 'node:fs';
import path from 'node:path';
import { JSX, KindRouter, RendererEvent } from 'typedoc';
import { extensionConfig } from '../extensionConfig.mjs';

/** Puts all pages in one folder (e.g., `filters.GlowFilter.html`), so the URLs are the same as with webdoc */
class FlatRouter extends KindRouter
{
    getIdealBaseName(reflection)
    {
        return reflection.getFullName();
    }
}

/** Get the first sentence of the comment on a class, function, etc. */
const getSummary = (reflection) =>
{
    const comment = reflection.comment ?? reflection.signatures?.[0]?.comment;
    const summary = (comment?.summary ?? [])
        .map((part) => part.text)
        .join('')
        .split(/\n\s*\n/)[0]
        .replace(/\s+/g, ' ')
        .trim();

    return summary.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? summary;
};

/** Create the index of all the pages, see https://llmstxt.org */
const createIndex = (pages) =>
{
    const lines = [`# ${extensionConfig.docsName}`];

    if (extensionConfig.docsDescription)
    {
        lines.push('', `> ${extensionConfig.docsDescription}`);
    }
    lines.push('', '## API', '', '- [README](index.html.md)');

    pages
        .filter(({ model, url }) => !model.isProject() && url !== 'modules.html')
        .sort((a, b) => a.url.localeCompare(b.url, 'en'))
        .forEach(({ model, url }) =>
        {
            const summary = getSummary(model);

            lines.push(`- [${model.getFullName()}](${url}.md)${summary ? `: ${summary}` : ''}`);
        });

    return `${lines.join('\n')}\n`;
};

/** Move the Markdown next to the HTML with the same name, and link the pages to each other */
const moveMarkdown = (markdownPath, pages) =>
{
    const docsPath = path.dirname(markdownPath);
    const urls = new Set(pages.map(({ url }) => url));

    for (const url of urls)
    {
        const contents = fs.readFileSync(path.join(markdownPath, url), 'utf8');

        fs.writeFileSync(
            path.join(docsPath, `${url}.md`),
            contents.replace(/\]\(([^)#\s]+)(#[^)\s]*)?\)/g, (link, target, anchor = '') =>
                (urls.has(target) ? `](${target}.md${anchor})` : link)),
            'utf8'
        );
    }
    fs.rmSync(markdownPath, { recursive: true });
    fs.writeFileSync(path.join(docsPath, 'llms.txt'), createIndex(pages), 'utf8');
};

/** Report to Google Analytics, if the docs have an identifier */
const addAnalytics = (app) =>
{
    const id = extensionConfig.docsGoogleAnalytics;

    if (!(/^G-\w+$/).test(id))
    {
        return;
    }

    app.renderer.hooks.on('head.end', () => [
        JSX.createElement('script', { async: true, src: `https://www.googletagmanager.com/gtag/js?id=${id}` }),
        JSX.createElement('script', null, JSX.createElement(JSX.Raw, {
            html: `window.dataLayer = window.dataLayer || [];`
                + `function gtag(){dataLayer.push(arguments);}`
                + `gtag('js', new Date());gtag('config', '${id}');`,
        })),
    ]);
};

/** TypeDoc plugin for the `docs` command */
export const load = (app) =>
{
    app.renderer.defineRouter('flat', FlatRouter);
    addAnalytics(app);

    app.renderer.on(RendererEvent.END, (event) =>
    {
        if (path.basename(event.outputDirectory) === '_markdown')
        {
            moveMarkdown(event.outputDirectory, event.pages);
        }
    });
};
