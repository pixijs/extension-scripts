import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (file) => fs.readFileSync(new URL(`docs/${file}`, import.meta.url), 'utf8');

// Same URL as with webdoc
assert.match(read('MySystem.html'), /Renderer system extension example/);
assert.match(read('MySystem.html.md'), /^# Class: MySystem/);
assert.match(read('llms.txt'), /- \[MySystem\]\(MySystem\.html\.md\): Renderer system extension example\./);
assert.match(read('index.html'), /gtag\('config', 'G-TEST'\)/);
assert.ok(!fs.existsSync(new URL('docs/_markdown', import.meta.url)));

// Every link in the Markdown goes to a file
for (const file of fs.readdirSync(new URL('docs', import.meta.url)).filter((name) => (/\.md$|\.txt$/).test(name)))
{
    for (const [, target] of read(file).matchAll(/\]\(([^)#:\s]+)(?:#[^)]*)?\)/g))
    {
        assert.ok(fs.existsSync(new URL(`docs/${target}`, import.meta.url)), `${file} links to ${target}`);
    }
}
