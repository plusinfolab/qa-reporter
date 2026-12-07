const path = require('path');

module.exports = {
    darkMode: 'class',
    content: [
        path.resolve(__dirname, 'resources/js/**/*.{ts,tsx}'),
        path.resolve(__dirname, 'resources/views/**/*.blade.php'),
    ],
    theme: {
        extend: {},
    },
    plugins: [],
};
