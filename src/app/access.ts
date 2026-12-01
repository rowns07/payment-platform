import { ButtonModule } from 'primeng/button';
import { InputTextModule } from 'primeng/inputtext';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from './core/auth.service';
import { Portal } from './app';

@Component({selector: 'app-root', standalone: true, imports: [FormsModule, Portal, ButtonModule, InputTextModule], templateUrl: './access.html'})
export class Access {
  auth = inject(AuthService);
  email = ''; password = ''; showPassword = signal(false); error = signal('');
  login() {
    this.error.set('');
    if (!this.auth.login(this.email, this.password)) {
      this.error.set('E-mail ou senha incorretos. Confira os dados e tente novamente.');
    }
    this.password = ''; this.showPassword.set(false);
  }
}
