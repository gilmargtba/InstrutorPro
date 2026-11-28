import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { publicMediaUrl } from '../../core/api-url';
import {
  InstructorSearchProvider,
  InstructorStateSummary,
  SearchFilters,
  SearchInstructor,
} from '../../demo/instructor-search.provider';

@Component({
  selector: 'app-instructor-quiz',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="quiz-page" aria-labelledby="quiz-title">
      <header class="quiz-intro">
        <p class="eyebrow">Busca guiada · cerca de 1 minuto</p>
        <h1 id="quiz-title">Encontre instrutores que atendem ao que você procura</h1>
        <p>Escolha sua cidade e os detalhes da aula. Mostraremos somente perfis publicados que correspondem aos filtros.</p>
      </header>

      <form class="quiz-form" (ngSubmit)="findInstructors()">
        <fieldset>
          <legend><span>1</span> Onde você quer fazer as aulas?</legend>
          @if (directoryLoading()) {<p role="status">Carregando cidades com instrutores…</p>}
          @else if (directoryError()) {<p role="alert">Não foi possível carregar as cidades. <button type="button" class="text-button" (click)="loadDirectory()">Tentar novamente</button></p>}
          @else {
            <div class="field-row">
              <label for="quiz-uf">UF
                <select id="quiz-uf" name="uf" [(ngModel)]="uf" (ngModelChange)="city = ''; resetResults()" required>
                  <option value="">Selecione a UF</option>
                  @for (state of states(); track state.uf) {<option [value]="state.uf">{{state.uf}}</option>}
                </select>
              </label>
              <label for="quiz-city">Cidade
                <select id="quiz-city" name="city" [(ngModel)]="city" (ngModelChange)="resetResults()" [disabled]="!uf" required>
                  <option value="">Selecione a cidade</option>
                  @for (item of cities(); track item.name) {<option [value]="item.name">{{item.name}} ({{item.count}})</option>}
                </select>
              </label>
            </div>
          }
          <a routerLink="/aluno/sem-instrutor">Minha cidade ainda não aparece</a>
        </fieldset>

        <fieldset>
          <legend><span>2</span> Qual categoria você procura?</legend>
          <label for="quiz-category" class="single-field">Categoria da CNH
            <select id="quiz-category" name="category" [(ngModel)]="category" (ngModelChange)="resetResults()" required>
              <option value="">Selecione a categoria</option>
              @for (item of categories; track item) {<option [value]="item">Categoria {{item}}</option>}
            </select>
          </label>
        </fieldset>

        <fieldset>
          <legend><span>3</span> Como prefere fazer a aula?</legend>
          <div class="field-row">
            <label for="quiz-transmission">Câmbio
              <select id="quiz-transmission" name="transmission" [(ngModel)]="transmission" (ngModelChange)="resetResults()">
                <option value="">Manual ou automático</option>
                <option value="MANUAL">Manual</option>
                <option value="AUTOMATIC">Automático</option>
              </select>
            </label>
            <label for="quiz-vehicle">Veículo do instrutor
              <select id="quiz-vehicle" name="vehicle" [(ngModel)]="vehicle" (ngModelChange)="resetResults()">
                <option value="">Tanto faz</option>
                <option value="yes">Preciso de veículo</option>
              </select>
            </label>
          </div>
        </fieldset>

        <fieldset>
          <legend><span>4</span> Tem um preço máximo por aula?</legend>
          <label for="quiz-price" class="single-field">Valor em reais (opcional)
            <input id="quiz-price" name="price" type="number" min="1" step="0.01" inputmode="decimal" placeholder="Ex.: 100" [(ngModel)]="maxPrice" (ngModelChange)="resetResults()">
          </label>
          <p class="help">Os valores são informados pelos instrutores. Confirme duração e condições diretamente com o profissional.</p>
        </fieldset>

        <fieldset>
          <legend><span>5</span> O que gostaria de combinar na conversa? (opcional)</legend>
          <div class="field-row">
            <label for="quiz-period">Período que prefere
              <select id="quiz-period" name="period" [ngModel]="period()" (ngModelChange)="period.set($event); copyStatus.set('')">
                <option value="">Qualquer período</option>
                <option value="morning">Manhã</option>
                <option value="afternoon">Tarde</option>
                <option value="evening">Noite</option>
              </select>
            </label>
            <label for="quiz-goal">Seu objetivo
              <select id="quiz-goal" name="goal" [ngModel]="goal()" (ngModelChange)="goal.set($event); copyStatus.set('')">
                <option value="">Prefiro explicar depois</option>
                <option value="first_license">Começar as aulas práticas</option>
                <option value="confidence">Ganhar confiança ao dirigir</option>
                <option value="resume">Retomar a prática</option>
                <option value="retake">Preparar uma nova tentativa de prova</option>
              </select>
            </label>
          </div>
          <p class="help">Essas respostas só preparam a mensagem abaixo. Não filtram nem classificam instrutores, e não confirmam horário disponível.</p>
        </fieldset>

        <div class="quiz-actions">
          <button type="submit" [disabled]="directoryLoading() || searching() || !city || !category">{{searching() ? 'Buscando…' : 'Ver instrutores'}}</button>
          <p>Suas respostas ficam nesta tela e não são salvas como perfil. A busca registra eventos operacionais mínimos; período e objetivo não são enviados à API.</p>
        </div>
      </form>

      @if (searchError()) {<p class="result-message error" role="alert">Não foi possível consultar os instrutores agora. Tente novamente.</p>}
      @if (searched() && !searchError()) {
        <section class="quiz-results" aria-labelledby="quiz-results-title" aria-live="polite">
          <div class="result-heading">
            <p class="eyebrow">Resultado da busca guiada</p>
            <h2 id="quiz-results-title">{{results().length}} {{results().length === 1 ? 'instrutor encontrado' : 'instrutores encontrados'}} em {{city}}/{{uf}}</h2>
            <p>Critérios usados: categoria {{category}}@if(transmission){, câmbio {{transmission === 'MANUAL' ? 'manual' : 'automático'}}}@if(vehicle === 'yes'){, com veículo do instrutor}@if(maxPrice){, até {{formatPrice(maxPrice)}} por aula}. Ordem: menor preço anunciado. Não avaliamos horários, especialidade ou preferência por gênero sem dados confirmados.</p>
            <p>A revisão da plataforma não substitui a conferência do credenciamento no órgão de trânsito competente.</p>
          </div>
          @if (!results().length) {
            <div class="empty-results"><p>Nenhum perfil publicado atende a todas essas escolhas nesta cidade.</p>
              <p>Altere um filtro ou confira todos os instrutores da cidade no mapa.</p>
              <a [routerLink]="['/aluno/instrutores/mapa']" [queryParams]="{uf, cidade:city, local:city + ', ' + uf}">Ver todos no mapa</a>
            </div>
          } @else {
            <div class="contact-brief">
              <h3>Mensagem para iniciar a conversa</h3>
              <p>Confira e copie se quiser. Você decide se vai enviá-la ao abrir o contato do instrutor.</p>
              <textarea #contactMessageText readonly rows="4" [value]="contactMessage()" aria-label="Mensagem sugerida para o instrutor"></textarea>
              <button type="button" (click)="copyMessage(contactMessageText)">Copiar mensagem</button>
              @if (copyStatus()) {<p role="status">{{copyStatus()}}</p>}
            </div>
            <div class="result-list">
              @for (instructor of results(); track instructor.id) {
                <article class="result-card">
                  <div class="result-avatar">
                    @if (instructor.profile_photo_url) {<img [src]="photoUrl(instructor.profile_photo_url)" [alt]="'Foto aprovada de ' + instructor.display_name">}
                    @else {<i class="pi pi-user" aria-hidden="true"></i>}
                  </div>
                  <div class="result-content">
                    <h3>{{instructor.display_name}}</h3>
                    <p>{{instructor.city}}/{{instructor.uf}} · Categoria {{category}}</p>
                    <p class="reason">Por que apareceu: atende à categoria {{category}} na cidade escolhida@if(transmission){ e oferece câmbio {{transmission === 'MANUAL' ? 'manual' : 'automático'}}}@if(vehicle === 'yes'){, com veículo disponível}.</p>
                    @if (instructor.demo) {<small>Perfil demonstrativo</small>}
                  </div>
                  <div class="result-offer"><strong>{{formatPrice(instructor.price_amount)}}</strong><small>{{instructor.duration_minutes}} min por aula</small><a [routerLink]="['/aluno/instrutores', instructor.id]">Ver perfil e contato <i class="pi pi-arrow-right" aria-hidden="true"></i></a></div>
                </article>
              }
            </div>
          }
        </section>
      }
    </section>
  `,
  styleUrl: './instructor-quiz.component.scss',
})
export class InstructorQuizComponent {
  private readonly api = inject(InstructorSearchProvider);
  readonly states = signal<InstructorStateSummary[]>([]);
  readonly directoryLoading = signal(true);
  readonly directoryError = signal(false);
  readonly searching = signal(false);
  readonly searchError = signal(false);
  readonly searched = signal(false);
  readonly results = signal<SearchInstructor[]>([]);
  readonly copyStatus = signal('');
  readonly categories = ['A', 'B', 'C', 'D', 'E'];
  uf = '';
  city = '';
  category = '';
  transmission = '';
  vehicle = '';
  maxPrice: number | null = null;
  readonly period = signal('');
  readonly goal = signal('');
  private searchRevision = 0;

  constructor() { this.loadDirectory(); }

  cities() { return this.states().find(state => state.uf === this.uf)?.cities ?? []; }

  loadDirectory(): void {
    this.directoryLoading.set(true);
    this.directoryError.set(false);
    this.api.states().subscribe({
      next: response => { this.states.set(response.states); this.directoryLoading.set(false); },
      error: () => { this.directoryError.set(true); this.directoryLoading.set(false); },
    });
  }

  resetResults(): void {
    this.searchRevision++;
    this.searched.set(false);
    this.searchError.set(false);
    this.searching.set(false);
    this.results.set([]);
    this.copyStatus.set('');
  }

  findInstructors(): void {
    const selectedCity = this.cities().find(item => item.name === this.city);
    const point = selectedCity?.instructors?.[0];
    if (!this.uf || !this.category || !point) {
      this.searchError.set(true);
      return;
    }
    const revision = ++this.searchRevision;
    this.searchError.set(false);
    this.searched.set(false);
    this.searching.set(true);
    const filters: SearchFilters = {
      location: `${this.city}, ${this.uf}`,
      radius: null,
      category: this.category,
      transmission: this.transmission,
      vehicleAvailable: this.vehicle === 'yes' ? true : null,
      maxPrice: this.maxPrice && this.maxPrice > 0 ? this.maxPrice : null,
      ordering: 'price',
    };
    this.api.search(point.latitude, point.longitude, filters, this.uf, this.city).subscribe({
      next: response => {
        if (revision !== this.searchRevision) return;
        this.results.set(response.results);
        this.searching.set(false);
        this.searched.set(true);
      },
      error: () => {
        if (revision !== this.searchRevision) return;
        this.searchError.set(true);
        this.searching.set(false);
      },
    });
  }

  photoUrl(path: string): string { return publicMediaUrl(path) ?? ''; }
  formatPrice(value: number): string { return new Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'}).format(Number(value)); }

  contactMessage(): string {
    const periodLabels: Record<string, string> = {morning: 'pela manhã', afternoon: 'à tarde', evening: 'à noite'};
    const goalLabels: Record<string, string> = {
      first_license: 'começar as aulas práticas',
      confidence: 'ganhar confiança ao dirigir',
      resume: 'retomar a prática de direção',
      retake: 'me preparar para uma nova tentativa de prova',
    };
    const parts = [
      `Olá! Encontrei seu perfil na InstrutorProCNH para aulas da categoria ${this.category} em ${this.city}/${this.uf}.`,
    ];
    if (goalLabels[this.goal()]) parts.push(`Gostaria de ${goalLabels[this.goal()]}.`);
    if (periodLabels[this.period()]) parts.push(`Prefiro aulas ${periodLabels[this.period()]}.`);
    parts.push('Você atende nessa região? Podemos confirmar horários, valor e condições das aulas?');
    return parts.join(' ');
  }

  async copyMessage(textarea: HTMLTextAreaElement): Promise<void> {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard indisponível');
      await navigator.clipboard.writeText(this.contactMessage());
      this.copyStatus.set('Mensagem copiada. Abra o perfil e cole-a se decidir conversar com o instrutor.');
    } catch {
      textarea.select();
      this.copyStatus.set('Não foi possível copiar automaticamente. Selecione e copie o texto acima.');
    }
  }
}
