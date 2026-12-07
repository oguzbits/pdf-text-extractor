import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import unusedImports from 'eslint-plugin-unused-imports';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const BASE_SYNTAX_RULES = [
  {
    selector: 'ExportAllDeclaration',
    message: 'Avoid `export *`; list exports explicitly.',
  },
  {
    selector: "TSAsExpression > TSAsExpression[typeAnnotation.type='TSUnknownKeyword']",
    message: 'Avoid `as unknown as`; validate with Zod or narrow types explicitly.',
  },
];

const NO_PROCESS_ENV_RULE = {
  selector: "MemberExpression[object.name='process'][property.name='env']",
  message: 'Only src/server/index.ts may read process.env.',
};

export default defineConfig([
  globalIgnores(['dist/**', 'coverage/**', 'node_modules/**', 'tmp/**', 'pnpm-lock.yaml']),
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    plugins: {
      'unused-imports': unusedImports,
      'simple-import-sort': simpleImportSort,
    },
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      'unused-imports/no-unused-imports': 'error',
      'unused-imports/no-unused-vars': [
        'error',
        { varsIgnorePattern: '^_', argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
      'simple-import-sort/imports': 'error',
      'simple-import-sort/exports': 'error',
      'no-empty': ['error', { allowEmptyCatch: false }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/ban-ts-comment': ['error', { 'ts-ignore': true, 'ts-nocheck': true }],
      'no-restricted-syntax': ['error', ...BASE_SYNTAX_RULES],
    },
  },
  {
    // Clean-code limits for application code.
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      complexity: ['error', 10],
      'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
      'max-lines': ['error', { max: 300, skipBlankLines: true, skipComments: true }],
      'max-depth': ['error', 3],
      'max-params': ['error', 4],
      'no-nested-ternary': 'error',
    },
  },
  {
    // src/shared: pure SSOT contracts only (schemas, types, constants).
    files: ['src/shared/**/*.ts'],
    rules: {
      'no-console': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            { group: ['node:*'], message: 'src/shared must stay runtime-agnostic (no node:*).' },
            {
              group: ['../core/*', '../server/*', '../web/*'],
              message: 'src/shared may not import other application layers.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        ...BASE_SYNTAX_RULES,
        NO_PROCESS_ENV_RULE,
        {
          selector:
            'FunctionDeclaration, FunctionExpression, ArrowFunctionExpression, ClassDeclaration',
          message: 'src/shared holds contracts and constants only (no functions or classes).',
        },
      ],
    },
  },
  {
    // src/core: pure deterministic logic, may import from src/shared only.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-console': 'error',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'hono', message: 'src/core must not import HTTP frameworks.' },
            { name: 'node:fs', message: 'src/core must not perform filesystem I/O.' },
            { name: 'node:fs/promises', message: 'src/core must not perform filesystem I/O.' },
            { name: 'node:http', message: 'src/core must not perform network I/O.' },
            { name: 'node:https', message: 'src/core must not perform network I/O.' },
            { name: 'node:worker_threads', message: 'Worker orchestration belongs in src/server.' },
            { name: 'node:child_process', message: 'src/core must not spawn processes.' },
          ],
          patterns: [
            {
              group: ['../server/*', '../web/*', 'hono/*', '@hono/*'],
              message: 'src/core may import from src/shared only.',
            },
          ],
        },
      ],
      'no-restricted-syntax': ['error', ...BASE_SYNTAX_RULES, NO_PROCESS_ENV_RULE],
    },
  },
  {
    // src/server: Node I/O layer; never imports src/web; no console; process.env only in index.ts.
    files: ['src/server/**/*.ts'],
    rules: {
      'no-console': 'error',
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'react', message: 'src/server must not import React.' },
            { name: 'react-dom', message: 'src/server must not import React DOM.' },
          ],
          patterns: [{ group: ['../web/*'], message: 'src/server must not import src/web.' }],
        },
      ],
      'no-restricted-syntax': ['error', ...BASE_SYNTAX_RULES, NO_PROCESS_ENV_RULE],
    },
  },
  {
    files: ['src/server/index.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...BASE_SYNTAX_RULES],
    },
  },
  {
    // src/web: browser React layer; may import from src/shared only.
    files: ['src/web/**/*.{ts,tsx}'],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            { name: 'unpdf', message: 'PDF parsing runs on the server, not in src/web.' },
            { name: 'hono', message: 'src/web must not import server libraries.' },
          ],
          patterns: [
            {
              group: ['../core/*', '../server/*', 'node:*', 'hono/*', '@hono/*'],
              message: 'src/web may import from src/shared only.',
            },
          ],
        },
      ],
      'no-restricted-syntax': ['error', ...BASE_SYNTAX_RULES, NO_PROCESS_ENV_RULE],
    },
  },
]);
