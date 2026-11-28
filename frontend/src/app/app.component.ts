import { Component, inject, OnInit } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { environment } from '../environments/environment';
import { PwaUpdateService } from './core/pwa-update.service';

@Component({selector:'app-root',imports:[RouterLink,RouterLinkActive,RouterOutlet],template:`
<a class="skip-link" href="#conteudo">Pular para o conteúdo</a>
@if (pwaUpdates.updateAvailable()) {<aside class="pwa-update" role="status"><span>Uma nova versão está disponível.</span><button type="button" (click)="pwaUpdates.activateUpdate()">Atualizar agora</button><button type="button" (click)="pwaUpdates.updateAvailable.set(false)" aria-label="Fechar aviso de atualização">×</button></aside>}
@if(mobile){<header class="mobile-topbar"><a routerLink="/" aria-label="InstrutorProCNH — início"><img src="/logo-cnh.svg" alt="InstrutorProCNH"></a></header>}@else{<header class="topbar"><a routerLink="/" class="brand" aria-label="InstrutorProCNH — início"><img src="/logo-cnh.svg" alt="InstrutorProCNH — encontre instrutores para sua jornada CNH"></a><nav aria-label="Navegação principal"><a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{exact:true}">Início</a><a routerLink="/aluno/instrutores" routerLinkActive="active">Encontrar instrutor</a><a routerLink="/aluno/quiz" routerLinkActive="active">Quiz rápido</a><a routerLink="/aluno/sem-instrutor" routerLinkActive="active">Sem instrutor na região?</a><a [routerLink]="instructorSignupPath" routerLinkActive="active">Sou instrutor</a><a routerLink="/blog" routerLinkActive="active">Blog</a>@if(cfcEnabled){<a routerLink="/cfc/cadastro" routerLinkActive="active">CFC / Autoescola</a>}<a routerLink="/baixar-app" routerLinkActive="active">Instalar app</a><a routerLink="/entrar" routerLinkActive="active">Entrar</a>@if(studentRegistrationVisible){<a routerLink="/cadastro/aluno" routerLinkActive="active">Criar conta</a>}<a class="nav-search" routerLink="/aluno/instrutores/mapa">Buscar <i class="pi pi-arrow-right" aria-hidden="true"></i></a></nav></header>}
<main id="conteudo"><router-outlet /></main>@if(mobile){<nav class="mobile-bottom-nav" aria-label="Navegação do aluno"><a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{exact:true}"><i class="pi pi-home"></i> Início</a><a routerLink="/aluno/instrutores/mapa" routerLinkActive="active"><i class="pi pi-search"></i> Buscar</a><a routerLink="/aluno/sem-instrutor" routerLinkActive="active"><i class="pi pi-bell"></i> Aviso</a><a routerLink="/privacidade" routerLinkActive="active"><i class="pi pi-lock"></i> Privacidade</a></nav>}@else{<footer class="site-footer"><div class="footer-inner"><div class="footer-brand"><img src="/logo-cnh.svg" alt="InstrutorProCNH"><p>Encontre instrutores para a sua jornada de direção.</p></div><div><h2>Explore</h2><a routerLink="/aluno/instrutores">Encontrar instrutor</a><a routerLink="/aluno/quiz">Quiz rápido</a><a routerLink="/aluno/sem-instrutor">Sem instrutor na região?</a><a [routerLink]="instructorSignupPath">Sou instrutor</a>@if(cfcEnabled){<a routerLink="/cfc/cadastro">CFC / Autoescola</a>}</div><div><h2>Informações</h2><a routerLink="/blog">Blog</a><a routerLink="/baixar-app">Instalar app</a><a routerLink="/privacidade">Política de Privacidade</a><a routerLink="/termos">Termos de uso</a></div></div><div class="footer-bottom"><span>© 2026 InstrutorProCNH</span><span>A conexão que te move.</span></div></footer>}`,styleUrl:'./app.component.scss'})
export class AppComponent implements OnInit {
  readonly pwaUpdates = inject(PwaUpdateService);
  readonly mobile = environment.mobile;
  readonly cfcEnabled = environment.cfcEnabled;
  readonly instructorSignupPath = environment.production
    ? '/cadastro/instrutor'
    : '/profissional/instrutor/entrada';
  readonly studentRegistrationVisible = !environment.production;

  ngOnInit(): void {
    this.pwaUpdates.init();
  }
}
