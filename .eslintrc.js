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
        'vuetify/grid-usage': 'warn',
        // House style: 4-space indents and semicolons, unlike 'standard'
        indent: ['error', 4, { SwitchCase: 1 }],
        semi: ['error', 'always'],
        'space-before-function-paren': ['error', { anonymous: 'always', named: 'never', asyncArrow: 'always' }],
        'comma-dangle': ['error', 'only-multiline'],
    },
    overrides: [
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
