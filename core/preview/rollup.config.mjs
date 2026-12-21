// Builds a local preview of Kvell's screens with synthetic data, no Salesforce needed.
import { screens } from '../build/screens.mjs';

export default screens('core/preview/app.js', 'core/preview/dist/app.js', { mode: 'development', part: 'core/preview/part.js' });
