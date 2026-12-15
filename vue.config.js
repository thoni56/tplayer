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
                linux: {
                    target: ['snap', 'AppImage', 'deb'],
                    icon: './public/tplayer.png',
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
