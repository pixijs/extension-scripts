#!/usr/bin/env node

import chalk from 'chalk';
import { glob } from 'glob';
import { promises } from 'node:fs';
import path from 'node:path';
import url from 'url';
import { extensionConfig, packageInfo } from './extensionConfig.mjs';
import { bump } from './utils/bump.mjs';
import { pathExists } from './utils/pathExists.mjs';
import { prefix } from './utils/prefix.mjs';
import { spawn } from './utils/spawn.mjs';
import { template } from './utils/template.mjs';

const __dirname = url.fileURLToPath(new URL('.', import.meta.url));
const scriptsPkg = JSON.parse(await promises.readFile(
    path.join(__dirname, '../package.json'),
    { encoding: 'utf8' }
));

/** Build the project using Rollup */
const bundle = (...args) =>
{
    const rollupConfig = path.join(__dirname, 'configs/rollup.mjs');

    return spawn('rollup', [
        '-c', rollupConfig,
        ...args,
        ...extensionConfig.silent ? ['--silent'] : [],
    ]);
};

/** Ensure that the project has a tsconfig */
const ensureTsconfig = async (tsconfigFile) =>
{
    const tsconfig = tsconfigFile ?? path.join(process.cwd(), extensionConfig.tsconfig);

    if (!(await pathExists(tsconfig)))
    {
        // eslint-disable-next-line no-console
        console.log(chalk.red(`${prefix} Error: TypeScript configuration file "${path.basename(tsconfig)}"`
            + ` not found but is required for linting and building.`));

        process.exit(1);
    }

    return tsconfig;
};

/**
 * Wrapper for using typescript's CLI
 * @param {string} tsconfigFile Optional absolute path to the tsconfig file
 *
 */
const tsc = async (tsconfigFile, ...args) =>
    spawn('tsc', ['-p', await ensureTsconfig(tsconfigFile), ...args]);

/** Wrapper for Vitest */
const test = async (additionalArgs) =>
{
    // Vitest finds the project's own config, otherwise use the default one
    const [vitestConfig] = await glob('vitest.config.{js,mjs,cjs,ts,mts,cts}');

    // Vitest isn't always on the PATH, for instance if the project depends on something which conflicts with it
    const vitest = url.fileURLToPath(new URL('vitest.mjs', import.meta.resolve('vitest/package.json')));

    await spawn('node', [
        vitest,
        'run',
        ...vitestConfig ? [] : ['--config', path.join(__dirname, 'configs/vitest.mjs')],
        ...additionalArgs,
    ]);
};

/** Type-check the source, and the tests if they have a tsconfig */
const types = async () =>
{
    const testTsconfig = path.join(process.cwd(), 'test/tsconfig.json');

    await tsc(null, '-noEmit');

    if (await pathExists(testTsconfig))
    {
        await tsc(testTsconfig, '-noEmit');
    }
};

/** Generate the types into the lib folder */
const bundleTypes = async () =>
{
    let tsconfigTypesFile = extensionConfig.tsconfigTypes
        ? path.join(process.cwd(), extensionConfig.tsconfigTypes) : null;

    // If no tsconfig types file is defined, we will create one
    // based on the current tsconfig.json file
    if (!tsconfigTypesFile)
    {
        const tsconfigFile = await ensureTsconfig();

        tsconfigTypesFile = tsconfigFile.replace(/\.json$/, '.types.json');

        await promises.writeFile(tsconfigTypesFile, JSON.stringify({
            // Extend instead of parsing, because the file can contain comments
            extends: `./${path.basename(tsconfigFile)}`,
            compilerOptions: {
                // Just emit the declaration files only
                declaration: true,
                emitDeclarationOnly: true,
                outDir: './lib',
                // make sure we exclude anything, such as scripts,
                // outside of the src folder to avoid lib/src/index.d.ts
                rootDir: './src',
                // Always emit, even if nothing changed since the last build
                composite: false,
                incremental: false,
                tsBuildInfoFile: null,
            },
            // Make sure to exclude any test files, and the output from previous builds
            exclude: ['**/__tests__', '**/*.test.*', '**/*.spec.*', 'test', 'vitest.config.*', 'lib']
        }, null, 2), 'utf8');
    }

    // Clean up if the tsconfig file was generated, also if there are errors
    const cleanup = async () =>
    {
        if (!extensionConfig.tsconfigTypes)
        {
            await promises.rm(tsconfigTypesFile, { force: true });
        }
    };

    await spawn('tsc', ['-p', await ensureTsconfig(tsconfigTypesFile)], cleanup);
};

/** Run ESlint with built-in config */
const lint = async (additionalArgs = []) =>
{
    // Ensure that the project has a tsconfig
    await ensureTsconfig();

    const eslintMJS = path.join(process.cwd(), 'eslint.config.mjs');
    const eslintJS = path.join(process.cwd(), 'eslint.config.js');
    const isDefined = 'eslintConfig' in packageInfo
        || await pathExists(eslintMJS)
        || await pathExists(eslintJS);

    if (!isDefined)
    {
        // We copy this file to the project if one doesn't exist
        // because using ESLint's -c parameter turns off eslintrc
        // which means that, tests, etc. won't be linted with a local .eslintrc
        await promises.copyFile(path.join(__dirname, 'configs/eslint.config.mjs'), eslintMJS);
    }

    const cleanup = async () =>
    {
        if (!isDefined)
        {
            await promises.unlink(eslintMJS);
        }
    };

    await spawn('eslint', [
        '--no-error-on-unmatched-pattern',
        ...extensionConfig.lint,
        ...additionalArgs,
    ], cleanup);
};

/** Open the exmaples folder */
const serve = async () =>
{
    if (!(await pathExists(path.join(process.cwd(), extensionConfig.serve))))
    {
        console.error(chalk.red(`${prefix} Error: No "${extensionConfig.serve}" folder found, stopping.\n`));
        process.exit(1);
    }

    spawn('http-server', [
        '.',
        '-a', 'localhost',
        '-o', extensionConfig.serve,
    ]);
};

/** Create the documentation */
const docs = async () =>
{
    // Clear the current docs
    await spawn('rimraf', [extensionConfig.docsDestination]);

    if (extensionConfig.docsGenerator === 'typedoc')
    {
        // The entry point is a glob, where the backslashes of an absolute path on Windows would be escapes
        await spawn('typedoc', [extensionConfig.source, '--options', path.join(__dirname, 'configs/typedoc.mjs')]);

        return;
    }

    if (!extensionConfig.silent)
    {
        // eslint-disable-next-line no-console
        console.log(chalk.yellow(`${prefix} webdoc will be removed in a future major version. `
            + `Set "docsGenerator" to "typedoc" to move to TypeDoc.`));
    }

    const templateConfig = path.join(__dirname, 'configs/webdoc.json');
    const webdocConfig = path.join(process.cwd(), '.webdoc.json');
    const contents = await promises.readFile(templateConfig, 'utf8');
    const cleanup = async () => await promises.unlink(webdocConfig);

    await promises.writeFile(webdocConfig, template(contents, extensionConfig), 'utf8');
    await spawn('webdoc', ['-c', webdocConfig], cleanup);
};

/** Clean up the package contents */
const cleanPackage = async (...args) =>
{
    const config = path.join(__dirname, 'configs/clean-package.json');

    await spawn('clean-package', [
        ...args,
        '--config', config,
    ]);
};

/** Supported commands */
const Command = {
    Build: 'build',
    Bump: 'bump',
    Bundle: 'bundle',
    Clean: 'clean',
    Deploy: 'deploy',
    Docs: 'docs',
    GitPush: 'git-push',
    Lint: 'lint',
    Pack: 'pack',
    Publish: 'publish',
    Release: 'release',
    Serve: 'serve',
    Test: 'test',
    Types: 'types',
    Upload: 'upload',
    Version: 'version',
    Watch: 'watch',
};

/** Workflow tasks */
const Aliases = {
    [Command.Build]: 'clean,lint,types,bundle',
    [Command.Deploy]: 'build,docs,upload',
    [Command.Release]: 'bump,test,deploy,publish,git-push',
};

/** Run one of the commands above */
const runCommand = async (command, additionalArgs) =>
{
    // Check for aliases
    if (Aliases[command])
    {
        await runCommand(Aliases[command], additionalArgs);

        return;
    }

    // Support for chaining commands, for example: "build,docs,test"
    if (command.includes(','))
    {
        const commands = command.split(',');

        for (const command of commands)
        {
            await runCommand(command, additionalArgs);
        }

        return;
    }

    switch (command)
    {
        case Command.Bump: {
            try
            {
                const nextVersion = await bump(packageInfo.version);

                await spawn('npm', ['version', nextVersion]);
            }
            catch (e)
            {
                console.error(chalk.red(`${prefix} Error: ${e.message}\n`));
                process.exit(1);
            }
            break;
        }
        case Command.Bundle: {
            await bundle();
            await bundleTypes();
            break;
        }
        case Command.Clean: {
            await spawn('rimraf', [
                'dist',
                'lib',
                ...extensionConfig.clean,
            ]);
            break;
        }
        case Command.Docs: await docs(); break;
        case Command.GitPush: {
            await spawn('git', ['push']);
            await spawn('git', ['push', '--tags']);

            break;
        }
        case Command.Lint: await lint(additionalArgs); break;
        case Command.Pack: {
            await cleanPackage();
            await spawn('npm', ['pack'], () => cleanPackage('restore'));
            break;
        }
        case Command.Publish: {
            await cleanPackage();
            await spawn('npm', ['publish', '--tag', process.env.XS_PUBLISH_TAG ?? 'latest'], () => cleanPackage('restore'));
            break;
        }
        case Command.Serve: serve().then(() => runCommand(Command.Watch)); break;
        case Command.Test: await test(additionalArgs); break;
        case Command.Types: await types(); break;
        case Command.Upload: {
            await spawn('gh-pages', [
                '-d', extensionConfig.deployRoot,
                '-b', extensionConfig.deployBranch,
                '-s', extensionConfig.deployFiles,
                '-f',
            ]);
            break;
        }
        case Command.Version: {
            // eslint-disable-next-line no-console
            console.log(`v${scriptsPkg.version}`);
            break;
        }
        case Command.Watch: bundle('-w'); break;
        default: {
            console.error(chalk.red(`${prefix} Error: Unknown command "${command}". `
            + `Only the following comands are supported: "${Object.values(Command).join('", "')}"\n`));
            process.exit(1);
        }
    }
};

const [command, ...args] = process.argv.slice(2);

// Support for separating the arguments, for example: "xs lint -- --fix"
runCommand(command, args[0] === '--' ? args.slice(1) : args);
