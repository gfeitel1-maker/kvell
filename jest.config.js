const { jestConfig } = require('@salesforce/sfdx-lwc-jest/config');

module.exports = {
    ...jestConfig,
    testMatch: ['**/__tests__/**/*.test.js', '<rootDir>/scripts/**/*.test.js'],
    coverageThreshold: {
        global: { branches: 90, functions: 95, lines: 95, statements: 95 }
    }
};
