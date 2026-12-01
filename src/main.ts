import { bootstrapApplication } from '@angular/platform-browser';
import { providePrimeNG } from 'primeng/config';
import { PaymentTheme } from './app/theme';
import { Access } from './app/access';
bootstrapApplication(Access, {providers: [providePrimeNG({theme: {preset: PaymentTheme, options: {darkModeSelector: false, cssLayer: {name: 'primeng', order: 'theme, base, primeng, components, utilities'}}}, csp: {nonce: document.querySelector<HTMLMetaElement>('meta[name=csp-nonce]')?.content}})]}).catch(() => {
  document.body.textContent = 'Não foi possível iniciar o portal. Recarregue a página.';
});
