// pdf-lib / fflate / the document converters expect a global Buffer-free environment, but a few
// dependencies (fontkit) look for Buffer, which React Native does not provide.
import { Buffer } from 'buffer';
import { registerRootComponent } from 'expo';
import App from './App';

if (typeof globalThis.Buffer === 'undefined') globalThis.Buffer = Buffer;
registerRootComponent(App);
