import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';
import { API_URL } from '../../core/api/api-url';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';

/** Messaggio mostrato nella chat. */
export interface MessaggioChat {
  role: 'user' | 'assistant';
  content: string;
}

/** Risposta di `POST /api/ai/chat`. */
interface RispostaChat {
  content: string;
  model: string;
}

/** Quanti messaggi della conversazione si inviano al modello: solo il necessario al task. */
const MESSAGGI_MASSIMI = 20;

/** Testo mostrato all'utente per ogni errore dell'assistente. */
export function messaggioErrore(errore: unknown): string {
  if (errore instanceof HttpErrorResponse) {
    switch (errore.status) {
      case 0:
        return "Nessuna connessione: l'assistente richiede internet.";
      case 403:
        return "L'assistente non è incluso nel tuo piano o nel tuo ruolo.";
      case 429:
        return "Hai esaurito le richieste dell'assistente per questo mese.";
      case 503:
        return "L'assistente non è configurato su questo server.";
    }
  }
  return 'Non è stato possibile ottenere una risposta. Riprova.';
}

/**
 * Chat con l'assistente AI. La rotta è protetta dalla funzionalità `aiAssistant`;
 * il backend ricontrolla piano, permesso e quota. Richiede la connessione (non è offline).
 */
@Component({
  selector: 'app-assistant',
  imports: [
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
  ],
  templateUrl: './assistente.component.html',
  styles: `
    .narrow {
      max-width: 820px;
    }
    .messages {
      min-height: 240px;
    }
    .message {
      margin: 8px 0;
      padding: 8px 12px;
      border-radius: var(--mat-sys-corner-medium);
      background: var(--mat-sys-surface-container-high);
      max-width: 80%;
    }
    .message.user {
      margin-left: auto;
      background: var(--mat-sys-primary-container);
      color: var(--mat-sys-on-primary-container);
    }
    .message p {
      margin: 2px 0 0;
    }
    .who {
      font: var(--mat-sys-label-small);
    }
    .input {
      display: flex;
      gap: 12px;
      align-items: center;
      width: 100%;
      padding: 0 8px 8px;
    }
    .grow {
      flex: 1;
    }
  `,
})
export class AssistenteComponent {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = inject(API_URL);

  readonly messages = signal<MessaggioChat[]>([]);
  readonly inviando = signal(false);
  draft = '';

  async send(): Promise<void> {
    const text = this.draft.trim();
    if (!text || this.inviando()) {
      return;
    }
    const utente: MessaggioChat = { role: 'user', content: text };
    const storia = [...this.messages(), utente];
    this.messages.set(storia);
    this.draft = '';
    this.inviando.set(true);
    try {
      const risposta = await firstValueFrom(
        this.http.post<RispostaChat>(`${this.apiUrl}/ai/chat`, {
          messages: storia.slice(-MESSAGGI_MASSIMI).map((m) => ({
            role: m.role === 'user' ? 'USER' : 'ASSISTANT',
            content: m.content,
          })),
        }),
      );
      this.messages.update((list) => [...list, { role: 'assistant', content: risposta.content }]);
    } catch (errore) {
      this.messages.update((list) => [
        ...list,
        { role: 'assistant', content: messaggioErrore(errore) },
      ]);
    } finally {
      this.inviando.set(false);
    }
  }
}
