import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-blog-index',
  imports: [RouterLink],
  template: `
    <div class="blog-shell">
      <p class="blog-eyebrow">Conteúdo InstrutorProCNH</p>
      <h1>Orientações para a jornada da CNH</h1>
      <p class="blog-lead">Guias para entender as etapas da atividade de instrutor e encontrar informações nos canais oficiais.</p>
      <a class="blog-feature" routerLink="/blog/como-ser-instrutor-autonomo">
        <span class="blog-feature-icon" aria-hidden="true"><i class="pi pi-car"></i></span>
        <span><small>Guia para profissionais</small><strong>Como começar como instrutor de trânsito autônomo</strong><span>Formação, autorização estadual e próximos passos para criar seu perfil.</span></span>
        <i class="pi pi-arrow-right" aria-hidden="true"></i>
      </a>
    </div>
  `,
  styleUrl: './blog-pages.component.scss',
})
export class BlogIndexComponent {}

@Component({
  selector: 'app-instructor-guide',
  imports: [RouterLink],
  template: `
    <article class="blog-shell blog-article">
      <nav class="blog-breadcrumb" aria-label="Caminho"><a routerLink="/">Início</a><span>›</span><a routerLink="/blog">Blog</a><span>›</span>Guia do instrutor</nav>
      <header class="blog-hero">
        <div>
          <p class="blog-eyebrow">Guia para profissionais</p>
          <h1>Como começar como instrutor de trânsito autônomo</h1>
          <p class="blog-lead">Entenda a diferença entre autorização para exercer a atividade e cadastro no InstrutorProCNH.</p>
          <small>Atualizado em 28 de novembro de 2026 · Consulte sempre as regras vigentes do seu estado.</small>
        </div>
        <div class="blog-hero-art" aria-hidden="true"><i class="pi pi-car"></i><span>Seu caminho começa com a informação certa.</span></div>
      </header>
      <div class="blog-layout">
        <div class="blog-content">
          <nav class="blog-toc" aria-label="Neste artigo">
            <strong>Neste artigo</strong>
            <a href="#autorizacao">Autorização e cadastro</a>
            <a href="#passos">Passos para começar</a>
            <a href="#plataforma">Perfil na plataforma</a>
            <a href="#fontes">Fontes oficiais</a>
          </nav>
          <section id="autorizacao">
            <h2>Autorização e cadastro são etapas diferentes</h2>
            <p>A atividade de instrutor de trânsito depende dos requisitos legais e da autorização do órgão executivo de trânsito do estado ou do Distrito Federal. Criar uma conta no InstrutorProCNH não concede credenciamento, autorização oficial nem validade às aulas.</p>
            <p>A regulamentação federal prevê atuação autônoma e vinculada. O procedimento para solicitar autorização, enviar documentos e manter o registro deve ser conferido no Detran da UF em que você pretende atuar.</p>
          </section>
          <section id="passos">
            <h2>Passos para começar</h2>
            <ol class="blog-steps">
              <li><strong>Consulte o Detran da sua UF.</strong> Verifique o serviço oficial de autorização e as instruções vigentes.</li>
              <li><strong>Confira formação e documentos.</strong> A Lei nº 12.302/2010 e a Resolução CONTRAN nº 1.020/2025 estabelecem a base federal; o processo administrativo é conduzido pelo órgão competente.</li>
              <li><strong>Aguarde a decisão oficial.</strong> Protocolo enviado ou curso concluído não equivalem à autorização.</li>
              <li><strong>Confirme as condições de atuação.</strong> Verifique veículo, identificação profissional e procedimentos de registro das aulas aplicáveis ao seu caso.</li>
            </ol>
          </section>
          <section id="plataforma">
            <h2>Depois, crie seu perfil no InstrutorProCNH</h2>
            <p>O cadastro permite informar sua área pública de atendimento, categorias, ofertas e documentos para revisão interna. A publicação na busca depende das verificações da plataforma e não substitui a autorização do Detran.</p>
            <a class="blog-cta" routerLink="/cadastro/instrutor">Criar conta de instrutor <i class="pi pi-arrow-right" aria-hidden="true"></i></a>
          </section>
          <section id="fontes" class="blog-sources">
            <h2>Fontes oficiais</h2>
            <ul>
              <li><a href="https://www.planalto.gov.br/ccivil_03/_ato2007-2010/2010/lei/l12302.htm" target="_blank" rel="noopener noreferrer">Lei nº 12.302/2010 — Presidência da República</a></li>
              <li><a href="https://www.gov.br/transportes/pt-br/assuntos/transito/conteudo-contran/resolucoes/Resolucao10202025.pdf" target="_blank" rel="noopener noreferrer">Resolução CONTRAN nº 1.020/2025 — Ministério dos Transportes</a></li>
            </ul>
            <p>Para documentos, prazos e andamento do pedido, consulte também o portal oficial do Detran da sua UF.</p>
          </section>
        </div>
        <aside class="blog-side"><strong>Encontre um instrutor</strong><p>Busque profissionais publicados por UF e cidade.</p><a routerLink="/aluno/instrutores">Buscar instrutor <i class="pi pi-arrow-right" aria-hidden="true"></i></a></aside>
      </div>
    </article>
  `,
  styleUrl: './blog-pages.component.scss',
})
export class InstructorGuideComponent {}
