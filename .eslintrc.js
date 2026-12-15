module.exports = {
    env: {
        browser: true, // For renderer process
        es6: true,
        node: true, // For main process
    },
    extends: [
        'standard', // Standard JavaScript style guide
        'plugin:@typescript-eslint/recommended', // TypeScript recommendations
        'plugin:vue/recommended', // Vue recommendations
    ],
    parser: 'vue-eslint-parser',
    parserOptions: {
        parser: '@typescript-eslint/parser', // Use TypeScript parser for `<script>` tags
        ecmaVersion: 2018,
        sourceType: 'module', // Allows for the use of imports
    },
    plugins: [
        'vue',
        'vuetify',
        '@typescript-eslint', // Add TypeScript plugin
    ],
    rules: {
        'vuetify/no-deprecated-classes': 'warn',
        // Protocol and IPC callbacks take objects, not Node-style errors
        'node/no-callback-literal': 'off',
        // Allow private constructors (singletons)
        'no-useless-constructor': 'off',
        '@typescript-eslint/no-useless-constructor': 'error',
        '@typescript-eslint/no-empty-function': ['error', { allow: ['private-constructors'] }],
        // Destructuring to omit properties is fine
        '@typescript-eslint/no-unused-vars': ['warn', { ignoreRestSiblings: true }],
        // House style: 4-space indents and semicolons, unlike 'standard'
        indent: ['error', 4, { SwitchCase: 1 }],
        semi: ['error', 'always'],
        'space-before-function-paren': ['error', { anonymous: 'always', named: 'never', asyncArrow: 'always' }],
        'comma-dangle': ['error', 'only-multiline'],
    },
    overrides: [
        {
            // Plain CommonJS (preload script)
            files: ['*.js'],
            rules: {
                '@typescript-eslint/no-var-requires': 'off',
            },
        },
        {
            // The store is written in plain 'standard' style
            files: ['src/store/**/*.ts', 'src/coverPreloader.ts'],
            rules: {
                indent: ['error', 2, { SwitchCase: 1 }],
                semi: ['error', 'never'],
            },
        },
    ],
};
