const { listenerCount } = require('cluster');
const { version } = require('./package.json');
const webpack = require('webpack');

module.exports = {
    configureWebpack: {
        devtool: 'source-map',
        plugins: [
            new webpack.DefinePlugin({
                'process.env.VUE_APP_VERSION': JSON.stringify(version)
            })
        ]
    },
    pluginOptions: {
        electronBuilder: {
            preload: 'src/preload.js',
            builderOptions: {
                artifactName: "${name}-Setup-${version}.${ext}",
                publish: [{
                    provider: 'github',
                    owner: 'thoni56',
                    repo: 'tplayer',
                    releaseType: 'release'
                }],
                // Built on a GitHub Actions Linux runner, see
                // .github/workflows/release-builds.yml. The AppImage
                // updates itself through latest-linux.yml.
                linux: {
                    target: ['AppImage', 'deb'],
                    icon: './public/tplayer.png',
                    category: 'Audio',
                    artifactName: "${name}-${version}-linux.${ext}",
                },
                // Built unsigned on a GitHub Actions macOS runner, see
                // .github/workflows/release-builds.yml. Squirrel.Mac refuses
                // unsigned updates, so the app only notifies about new versions.
                // The zip is still needed for latest-mac.yml.
                mac: {
                    target: [
                        { target: 'dmg', arch: ['universal'] },
                        { target: 'zip', arch: ['universal'] },
                    ],
                    icon: './public/tplayer.png',
                    category: 'public.app-category.music',
                    artifactName: "${name}-${version}-mac.${ext}",
                    sign: './build/adhoc-sign.js',
                },
                win: {
                    target: 'nsis',
                    icon: './public/tplayer.ico',
                    certificateSubjectName: "Open Source Developer Thomas Nilefalk",
                    // Single SHA-256 signature halves the smart card PIN prompts
                    signingHashAlgorithms: ['sha256']
                },
            },
        },
    },
};
