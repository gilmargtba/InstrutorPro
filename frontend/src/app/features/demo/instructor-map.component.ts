import { HttpErrorResponse } from '@angular/common/http';
import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, OnDestroy, ViewChild, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subject, Subscription, debounceTime, distinctUntilChanged, switchMap } from 'rxjs';

import {
  InstructorSearchProvider,
  SearchFilters,
  SearchInstructor,
  GeocodingResult,
  InstructorDirectoryEntry,
  InstructorStateSummary,
  AvailabilityInterestPolicy,
} from '../../demo/instructor-search.provider';
import { SearchMapProvider } from '../../demo/search-map.provider';
import { BRAZIL_UFS } from '../../shared/brazil-ufs';
import { environment } from '../../../environments/environment';
import { publicMediaUrl } from '../../core/api-url';
import { StudentLocationService } from '../../core/student-location.service';
import { WhatsappLinkService } from '../../core/whatsapp-link.service';

@Component({
  selector: 'app-instructor-map',
  imports: [FormsModule, RouterLink],
  template: `
    <section class="search-experience" [class.results-open]="searched">
      @if (!production) {<div class="demo-ribbon">
        <i class="pi pi-sparkles"></i>
        Experiência demonstrativa · profissionais e ofertas sintéticos
      </div>}

      <div class="search-hero">
        <p class="eyebrow">Encontre seu instrutor</p>
        <h1>Aprenda no seu ritmo, <span>perto de você.</span></h1>
        <p class="hero-copy">
          Compare áreas de atendimento, veículos e disponibilidade em uma busca simples e segura.
        </p>

        <div class="trust-points" aria-label="Diferenciais da busca">
          <span><i class="pi pi-shield"></i> Verificação interna</span>
          <span><i class="pi pi-map-marker"></i> Área de atendimento</span>
          <span><i class="pi pi-lock"></i> Sem GPS automático</span>
        </div>

        <form class="hero-search" (ngSubmit)="search()">
          <label>
            <span>Onde você procura?</span>
            <div class="location-field">
              <i class="pi pi-map-marker"></i>
              <input
                name="location"
                [(ngModel)]="filters.location"
                placeholder="Cidade, bairro ou CEP"
                autocomplete="postal-code"
                required
                (input)="suggest(filters.location)"
              />
            </div>
            @if (suggestions.length) {<div class="suggestions" role="listbox">@for (place of suggestions; track place.id) {<button type="button" (click)="choose(place)">{{place.label}}</button>}</div>}
          </label>
          <button type="submit" [disabled]="loading">
            @if (loading) {
              <i class="pi pi-spin pi-spinner"></i>
            } @else {
              <i class="pi pi-search"></i>
            }
            Buscar instrutores
          </button>
        </form>
        <p class="privacy-note">
          <i class="pi pi-info-circle"></i>
          Você informa a região. Sua localização precisa não é solicitada nem armazenada.
        </p>
        <button class="use-location" type="button" (click)="useMyLocation()"><i class="pi pi-crosshairs"></i> Usar minha localização</button>
        @if(locationMessage){<p class="location-message" role="status">{{locationMessage}}</p>}
        @if(pendingLocation){<label>Confirme a UF desta localidade
          <select name="confirmedUf" [(ngModel)]="confirmedUf"><option value="">Selecione a UF</option>@for(uf of brazilUfs;track uf){<option [value]="uf">{{uf}}</option>}</select>
        </label><button type="button" [disabled]="!confirmedUf" (click)="confirmLocationUf()">Confirmar UF</button>}

        <section class="instructor-directory" aria-labelledby="instructor-directory-title">
          <div class="directory-heading">
            <p class="eyebrow">Explore as cidades</p>
            <h2 id="instructor-directory-title">Instrutores por UF e cidade</h2>
            <p>Selecione a cidade para ver todos no mapa ou escolha um instrutor para abrir seu ponto público e as opções de contato.</p>
          </div>
          @if (directoryLoading) {
            <p role="status">Carregando cidades com instrutores…</p>
          } @else if (directoryError) {
            <p role="alert">Não foi possível carregar a lista. <button type="button" class="directory-retry" (click)="loadDirectory()">Tentar novamente</button></p>
          } @else if (!directoryStates.length) {
            <p>Nenhum instrutor publicado está disponível na busca neste momento.</p>
          } @else {
            <div class="directory-states">
              @for (state of directoryStates; track state.uf) {
                <details class="directory-state" [open]="directoryStates.length === 1">
                  <summary>{{ state.uf }} <span>{{ state.count }} {{ state.count === 1 ? 'instrutor' : 'instrutores' }}</span></summary>
                  @for (city of state.cities; track city.name) {
                    <div class="directory-city-group">
                      <button type="button" class="directory-city" (click)="openDirectoryCity(state.uf, city.name, city.instructors?.[0])">
                        <span>{{ city.name }}</span><span>{{ city.count }} {{ city.count === 1 ? 'instrutor' : 'instrutores' }} <i class="pi pi-arrow-right"></i></span>
                      </button>
                      @for (instructor of city.instructors ?? []; track instructor.id) {
                        <button type="button" class="directory-instructor" (click)="openDirectoryInstructor(state.uf, city.name, instructor)" [attr.aria-label]="'Ver ' + instructor.display_name + ' no mapa e opções de contato'">
                          <span class="directory-avatar" aria-hidden="true">
                            @if (instructor.profile_photo_url) {<img [src]="photoUrl(instructor.profile_photo_url)" alt="">}
                            @else { {{ initials(instructor.display_name) }} }
                          </span>
                          <span class="directory-instructor-details">
                            <strong>{{ instructor.display_name }}</strong>
                            <small>Atende em {{ city.name }}/{{ state.uf }}</small>
                            @if (instructor.vehicle) {<small>Veículo: {{ instructor.vehicle.make }} {{ instructor.vehicle.model }}</small>}
                            @if (instructor.price_amount != null) {<small class="directory-price">{{ instructor.price_from ? 'A partir de ' : 'Aula: ' }}{{ formatPrice(instructor.price_amount) }}</small>}
                            @if (instructor.categories?.length) {<span class="directory-categories">@for (category of instructor.categories; track category) {<small>Categoria {{ category }}</small>}</span>}
                          </span>
                          <i class="pi pi-chevron-right directory-arrow" aria-hidden="true"></i>
                        </button>
                      }
                    </div>
                  }
                </details>
              }
            </div>
          }
        </section>
      </div>

      <div class="map-workspace" id="resultado-busca">
        <form class="map-toolbar" (ngSubmit)="search()">
          <button class="back-to-intro" type="button" (click)="backToIntro()" aria-label="Voltar">
            <i class="pi pi-arrow-left"></i>
          </button>
          <div class="toolbar-location">
            <i class="pi pi-map-marker"></i>
            <input
              name="toolbarLocation"
              [(ngModel)]="filters.location"
              placeholder="Informe sua cidade"
              aria-label="Cidade ou região para buscar instrutores"
              required
              (input)="suggest(filters.location)"
            />
            @if (suggestions.length) {
              <div class="toolbar-suggestions" role="listbox">
                @for (place of suggestions; track place.id) {
                  <button type="button" (click)="choose(place)">{{ place.label }}</button>
                }
              </div>
            }
          </div>
          <button class="toolbar-nearby" type="button" (click)="useMyLocation()" aria-label="Usar minha localização" title="Usar minha localização">
            <i class="pi pi-crosshairs"></i>
          </button>
          <button class="toolbar-search" type="submit" [disabled]="loading">
            <i class="pi pi-search"></i><span>Buscar</span>
          </button>
          <button
            class="filter-toggle"
            type="button"
            [class.active]="filtersOpen"
            (click)="filtersOpen = !filtersOpen"
          >
            <i class="pi pi-sliders-h"></i><span>Filtros</span>
          </button>
        </form>
        @if (searched && locationMessage) {
          <p class="search-feedback" role="status">{{ locationMessage }}</p>
        }

        @if (filtersOpen) {
          <div class="filter-panel">
            <label>
              Categoria
              <select name="category" [(ngModel)]="filters.category">
                <option value="">Todas as categorias</option>
                <option value="A">Categoria A</option>
                <option value="B">Categoria B</option>
                <option value="C">Categoria C</option>
                <option value="D">Categoria D</option>
                <option value="E">Categoria E</option>
              </select>
            </label>
            <label>
              Transmissão
              <select name="transmission" [(ngModel)]="filters.transmission">
                <option value="">Manual ou automático</option>
                <option value="MANUAL">Manual</option>
                <option value="AUTOMATIC">Automático</option>
              </select>
            </label>
            <label>
              Veículo do instrutor
              <select name="vehicleAvailable" [(ngModel)]="filters.vehicleAvailable">
                <option [ngValue]="null">Qualquer opção</option>
                <option [ngValue]="true">Disponível</option>
                <option [ngValue]="false">Não disponível</option>
              </select>
            </label>
            <label>
              Raio de busca
              <input name="radius" type="number" min="1" max="5000" step="1"
                [disabled]="filters.radius === null" [(ngModel)]="filters.radius" />
            </label>
            <label class="check"><input name="anyDistance" type="checkbox"
              [ngModel]="anyDistance" (ngModelChange)="setAnyDistance($event)" />
              Qualquer distância (Brasil)</label>
            <label>
              Preço máximo
              <select name="maxPrice" [(ngModel)]="filters.maxPrice">
                <option [ngValue]="null">Qualquer preço</option>
                <option [ngValue]="80">Até R$ 80</option>
                <option [ngValue]="100">Até R$ 100</option>
                <option [ngValue]="150">Até R$ 150</option>
              </select>
            </label>
            <label>
              Ordenar
              <select name="ordering" [(ngModel)]="filters.ordering">
                <option value="distance">Mais próximos</option>
                <option value="price">Menor preço</option>
              </select>
            </label>
            <button type="button" (click)="search()">Aplicar filtros</button>
          </div>
        }

        @if(contactError){<p class="contact-error" role="alert">{{contactError}}</p>}

        <div class="mobile-tabs" aria-label="Visualização dos resultados">
          <button [class.active]="view === 'map'" (click)="setView('map')">
            <i class="pi pi-map"></i> Mapa
          </button>
          <button [class.active]="view === 'list'" (click)="setView('list')">
            <i class="pi pi-list"></i> Lista ({{ items.length }})
          </button>
        </div>

        <div class="map-stage" [class.list-view]="view === 'list'" [class.google-map]="mapSource() === 'google'">
          <div class="leaflet-map" #map></div>
          @if (selected) {
            <div class="selected-map-zoom">
              <button type="button" (click)="zoomToSelected()" [attr.aria-label]="'Aproximar o ponto público de ' + selected.display_name" title="Aproximar o instrutor selecionado">+</button>
              <button type="button" (click)="zoomOutFromSelected()" [attr.aria-label]="'Afastar o mapa do ponto público de ' + selected.display_name" title="Afastar o mapa do instrutor selecionado">−</button>
              <div class="selected-route-label" [title]="'Rota para ' + selected.display_name">
                <strong>Rota para {{ selected.display_name }}</strong>
                <small>Ponto público em {{ selected.city }}/{{ selected.uf }}</small>
              </div>
              <a [href]="directionsUrl(selected)" target="_blank" rel="noopener noreferrer"
                 [attr.aria-label]="'Abrir rota no Google Maps até a área pública de ' + selected.display_name">
                <i class="pi pi-directions" aria-hidden="true"></i> Abrir no Google Maps
              </a>
              @if (zoomMessage) {<span role="status">{{ zoomMessage }}</span>}
            </div>
          }

          @if (loading) {
            <div class="map-message"><i class="pi pi-spin pi-spinner"></i> Buscando na região…</div>
          } @else if (error) {
            <div class="map-message error">
              <span>Não foi possível consultar o mapa agora.</span>
              <button type="button" (click)="search()">Tentar novamente</button>
            </div>
          } @else if (searched && !items.length) {
            <div class="map-message empty">
              @if (citySearchLabel) {
                <span>Nenhum instrutor publicado em {{citySearchLabel}} com os filtros atuais. Cadastros ainda não publicados não aparecem na busca.</span>
              } @else {
                <span>Nenhum instrutor encontrado com os filtros atuais.</span>
              }
              @if (filters.category) {<button type="button" (click)="showAllCategories()">Ver todas as categorias</button>}
              @if (!anyDistance) {<button type="button" (click)="increaseRadius()">Aumentar raio</button>}
              <button type="button" (click)="filtersOpen=true">Alterar filtros</button>
              <button type="button" (click)="backToIntro()">Buscar outra região</button>
              <a routerLink="/aluno/sem-instrutor" [queryParams]="{uf: interestUf || null, cidade: interestCity || null, regiao: interestRegion || null}">Sem instrutor na região?</a>
              @if (interestPolicy?.enabled) {
                <button type="button" (click)="interestDialogOpen=true">Avise-me quando houver instrutor</button>
              }
            </div>
          }

          <section class="results-drawer" aria-live="polite">
            <header>
              <span class="drawer-handle" aria-hidden="true"></span>
              <div>
                <strong>{{ items.length }} {{ items.length === 1 ? 'instrutor encontrado' : 'instrutores encontrados' }}</strong>
                <small>{{ selected && !drawerOpen && view === 'map' ? selected.display_name : (filters.ordering==='price'?'Ordenados por menor preço':'Ordenados por distância') }}</small>
              </div>
              @if (selected && !drawerOpen && view === 'map') {
                <button type="button" class="show-all" (click)="toggleDrawer()">Ver perfil e contato</button>
              }
              @if (drawerOpen && selected && !showAllResults) {
                <button type="button" class="show-all" (click)="openResultList()">Ver todos</button>
              }
              <button type="button" (click)="toggleDrawer()" [attr.aria-expanded]="drawerOpen" [attr.aria-label]="drawerOpen ? 'Fechar resultados' : 'Abrir resultados'">
                <i class="pi" [class.pi-chevron-up]="!drawerOpen" [class.pi-chevron-down]="drawerOpen"></i>
              </button>
            </header>

            @if (drawerOpen || view === 'list') {
              <div class="result-cards">
                @for (instructor of visibleItems; track instructor.id) {
                  <article
                    tabindex="0"
                    [class.selected]="selected?.id === instructor.id"
                    (click)="select(instructor)"
                    (keydown.enter)="select(instructor)"
                  >
                    <div class="result-avatar" aria-hidden="true">
                      @if(instructor.profile_photo_url){<img [src]="photoUrl(instructor.profile_photo_url)" alt="">}@else { {{ initials(instructor.display_name) }} }
                    </div>
                    <div class="result-copy">
                      <strong>{{ instructor.display_name }}</strong>
                      @if(instructor.verified_claims.includes('CREDENTIAL_VERIFIED')){<em class="verified"><i class="pi pi-verified"></i> Credenciamento verificado</em>}
                      <span>{{ instructor.city }}/{{ instructor.uf }} · {{ instructor.distance_km }} km {{ citySearchLabel ? 'do ponto da busca' : 'de você' }}</span>
                      <small>
                        Categoria {{ instructor.categories.join(', ') }} ·
                        {{ instructor.transmission === 'MANUAL' ? 'Manual' : 'Automático' }}
                      </small>
                      @if(instructor.vehicle){<small>{{instructor.vehicle.make}} {{instructor.vehicle.model}} {{instructor.vehicle.year}}</small>}
                    </div>
                    <div class="result-action">
                      @if(instructor.price_from){<small>A partir de</small>}
                      <strong>R$ {{ instructor.price_amount }}</strong>
                      <small>{{instructor.duration_minutes}} min por aula</small>
                      <a
                        [routerLink]="['/aluno/instrutores', instructor.id]"
                        [queryParams]="{categoria: instructor.offer_category}"
                        (click)="$event.stopPropagation()"
                      >Ver perfil</a>
                      <button type="button" class="show-location" (click)="$event.stopPropagation(); showPublicPoint(instructor)" [attr.aria-label]="'Ver ponto público aproximado de ' + instructor.display_name + ' no mapa'">
                        <i class="pi pi-map-marker"></i> Ver ponto aproximado
                      </button>
                      <a [href]="directionsUrl(instructor)" target="_blank" rel="noopener noreferrer"
                         (click)="$event.stopPropagation()" [attr.aria-label]="'Abrir rota no Google Maps até a área pública de ' + instructor.display_name">
                        Rota para {{ instructor.display_name }}
                      </a>
                      <button type="button" class="whatsapp" (click)="$event.stopPropagation(); contact(instructor)"><i class="pi pi-whatsapp"></i> Chamar no WhatsApp</button>
                    </div>
                  </article>
                }
              </div>
            }
          </section>
        </div>

        <p class="map-credit">
          @if (mapSource() === 'maptiler') {© MapTiler · OpenStreetMap ·}
          Coordenadas e rotas terminam na área pública aproximada de atendimento, não em endereço residencial. O Google Maps pode pedir a origem ao abrir a rota.
        </p>
      </div>
      @if (interestDialogOpen && interestPolicy?.enabled) {
        <div class="interest-overlay" (click)="closeInterestDialog()">
          <section class="interest-dialog" role="dialog" aria-modal="true" aria-labelledby="interest-title" (click)="$event.stopPropagation()">
            @if (interestSaved) {
              <h2 id="interest-title">Pedido de aviso recebido</h2>
              <p>Se um instrutor estiver disponível em {{interestLocationLabel}}, a equipe poderá entrar em contato pelo WhatsApp dentro do prazo informado.</p>
              <p>Protocolo: <strong>{{interestReference}}</strong>. Guarde este número. Para retirar o consentimento depois, informe o protocolo e o mesmo telefone à equipe de privacidade.</p>
              <a href="mailto:focusgtba@gmail.com?subject=Retirada%20de%20interesse%20em%20instrutor">Contatar privacidade</a>
              <button type="button" (click)="closeInterestDialog()">Fechar</button>
            } @else {
              <h2 id="interest-title">Avise-me quando houver instrutor em {{interestLocationLabel}}</h2>
              <p>Deixe seu contato para que a equipe possa avisar você manualmente quando houver disponibilidade.</p>
              <form (ngSubmit)="submitInterest()">
                <label>Área de interesse
                  <select name="interestScope" [(ngModel)]="interestScope">
                    <option value="UF">Toda a UF</option><option value="CITY">Cidade</option><option value="REGION">Região da cidade</option>
                  </select>
                </label>
                <label>UF
                  <select name="interestUf" [(ngModel)]="interestUf" required><option value="">Selecione a UF</option>@for(uf of brazilUfs;track uf){<option [value]="uf">{{uf}}</option>}</select>
                </label>
                @if (interestScope !== 'UF') {<label>Cidade<input name="interestCity" [(ngModel)]="interestCity" required maxlength="120" /></label>}
                @if (interestScope === 'REGION') {<label>Bairro ou região (sem endereço residencial)<input name="interestRegion" [(ngModel)]="interestRegion" required maxlength="120" /></label>}
                <label>Nome completo<input name="interestName" [(ngModel)]="interestName" required maxlength="120" autocomplete="name" /></label>
                <label>WhatsApp com DDD<input name="interestPhone" [(ngModel)]="interestPhone" required maxlength="24" inputmode="tel" autocomplete="tel" /></label>
                <label>Data de nascimento<input name="interestBirthDate" [(ngModel)]="interestBirthDate" type="date" required autocomplete="bday" /></label>
                <p class="interest-retention">Dados guardados por até {{interestPolicy.retention_days}} dias. Não há aviso automático nem garantia de disponibilidade.</p>
                <label class="interest-consent"><input name="interestConsent" [(ngModel)]="interestConsent" type="checkbox" required /> {{interestPolicy.consent_text}} <a routerLink="/privacidade" target="_blank" rel="noopener">Política de Privacidade</a></label>
                @if (interestError) {<p role="alert">{{interestError}}</p>}
                <div class="interest-actions"><button type="button" (click)="closeInterestDialog()">Cancelar</button><button type="submit" [disabled]="interestSubmitting">{{interestSubmitting ? 'Enviando…' : 'Salvar'}}</button></div>
              </form>
            }
          </section>
        </div>
      }
    </section>
  `,
  styleUrls: ['./instructor-map.component.scss', './instructor-map-directory.component.scss', './instructor-map-interest.component.scss'],
})
export class InstructorMapComponent implements AfterViewInit, OnDestroy {
  @ViewChild('map') mapElement!: ElementRef<HTMLElement>;
  private readonly mapWheelListener = (event: WheelEvent) => this.onMapWheel(event);

  private readonly api = inject(InstructorSearchProvider);
  private readonly map = inject(SearchMapProvider);
  readonly mapSource = this.map.source;
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly location = inject(StudentLocationService);
  private readonly whatsapp = inject(WhatsappLinkService);
  readonly production = environment.production;
  readonly mobile = environment.mobile;

  filters: SearchFilters = {
    location: '',
    radius: null,
    category: '',
    transmission: '',
    vehicleAvailable: null,
    maxPrice: null,
    ordering: 'distance',
  };
  items: SearchInstructor[] = [];
  selected: SearchInstructor | null = null;
  loading = false;
  searched = false;
  error = false;
  filtersOpen = false;
  drawerOpen = false;
  showAllResults = true;
  anyDistance = true;
  view: 'map' | 'list' = 'map';
  suggestions: GeocodingResult[] = [];
  locationMessage = '';
  readonly brazilUfs = BRAZIL_UFS;
  pendingLocation: GeocodingResult | null = null;
  confirmedUf = '';
  contactError = '';
  zoomMessage = '';
  directoryStates: InstructorStateSummary[] = [];
  directoryLoading = false;
  directoryError = false;
  interestPolicy: AvailabilityInterestPolicy | null = null;
  interestDialogOpen = false;
  interestSaved = false;
  interestSubmitting = false;
  interestError = '';
  interestReference = '';
  interestName = '';
  interestPhone = '';
  interestBirthDate = '';
  interestConsent = false;
  interestScope: 'UF'|'CITY'|'REGION' = 'CITY';
  interestUf = '';
  interestCity = '';
  interestRegion = '';
  private interestKey = crypto.randomUUID();
  private cityScope = '';
  private ufScope = '';
  private scopedLocation = '';
  private requestedInstructorId = '';
  private readonly locationQueries = new Subject<string>();
  private readonly suggestionsRequest: Subscription;
  private geocodingRequest?: Subscription;
  private searchRequest?: Subscription;
  private directoryRequest?: Subscription;
  private searchRevision = 0;
  private radiusChoiceExplicit = false;

  constructor() {
    this.suggestionsRequest = this.locationQueries.pipe(
      debounceTime(350), distinctUntilChanged(), switchMap(query => this.api.geocode(query, 5))
    ).subscribe({next: response => this.suggestions=response.results, error:()=>this.suggestions=[]});
  }

  ngAfterViewInit() {
    this.mapElement.nativeElement.addEventListener('wheel', this.mapWheelListener, {capture: true, passive: false});
    this.map.mount(this.mapElement.nativeElement, (id) => {
      const item = this.items.find((candidate) => candidate.id === id);
      if (item) this.select(item);
    });
    const routedCategory = this.route.snapshot.queryParamMap.get('categoria');
    if (routedCategory && ['A', 'B', 'C', 'D', 'E'].includes(routedCategory)) {
      this.filters.category = routedCategory;
    }
    const routedRadius = this.route.snapshot.queryParamMap.get('raio');
    if (routedRadius === 'todos') {
      this.setAnyDistance(true);
    } else if (routedRadius !== null) {
      const radius = Number(routedRadius);
      if (Number.isInteger(radius) && radius >= 1 && radius <= 5000) {
        this.filters.radius = radius;
        this.anyDistance = false;
      }
    }
    const cityParameter = this.route.snapshot.queryParamMap.get('cidade')?.trim() ?? '';
    // City links may use either separate cidade/uf parameters or a single
    // human-readable value such as "Goiatuba, GO, Brasil".
    const cityParts = cityParameter.split(',').map(part => part.trim());
    const routedUf = this.route.snapshot.queryParamMap.get('uf')?.trim().toUpperCase()
      || (cityParts.length > 1 && this.brazilUfs.includes(cityParts[1].toUpperCase() as typeof BRAZIL_UFS[number])
        ? cityParts[1].toUpperCase() : '');
    const routedCity = cityParts[0] ?? '';
    const routedLocation = this.route.snapshot.queryParamMap.get('local')?.trim()
      || (routedCity && routedUf ? `${routedCity}, ${routedUf}, Brasil` : cityParameter);
    const routedLatitude = Number(this.route.snapshot.queryParamMap.get('lat'));
    const routedLongitude = Number(this.route.snapshot.queryParamMap.get('lng'));
    if (routedLocation && routedCity && routedUf && this.brazilUfs.includes(routedUf as typeof BRAZIL_UFS[number])) {
      this.cityScope = routedCity;
      this.ufScope = routedUf;
      this.scopedLocation = routedLocation;
      this.requestedInstructorId = this.route.snapshot.queryParamMap.get('instrutor') ?? '';
    }
    if (routedLocation) {
      this.filters.location = routedLocation;
      if (this.cityScope && Number.isFinite(routedLatitude) && Number.isFinite(routedLongitude) &&
          routedLatitude >= -35 && routedLatitude <= 6 && routedLongitude >= -74 && routedLongitude <= -32) {
        this.searched = true;
        this.loading = true;
        this.scrollToResults();
        this.searchFromPoint({
          id: '', label: routedLocation, latitude: routedLatitude, longitude: routedLongitude,
          place_type: 'locality', city: routedCity!, uf: routedUf!, uf_resolution: 'RESOLVED', bbox: null,
        }, this.beginSearch());
      } else {
        this.search();
      }
    } else if (this.mobile) {
      const position = this.location.takePending();
      if (position) this.searchFromCoordinates(position.latitude, position.longitude);
    }
    if (!routedLocation) this.loadDirectory();
  }

  loadDirectory() {
    this.directoryRequest?.unsubscribe();
    this.directoryLoading = true;
    this.directoryError = false;
    this.directoryRequest = this.api.states().subscribe({
      next: response => {
        this.directoryStates = response.states;
        this.directoryLoading = false;
        this.changeDetector.detectChanges();
      },
      error: () => {
        this.directoryLoading = false;
        this.directoryError = true;
        this.changeDetector.detectChanges();
      },
    });
  }

  openDirectoryCity(uf: string, city: string, point?: InstructorDirectoryEntry) {
    this.openDirectorySelection(uf, city, point);
  }

  openDirectoryInstructor(uf: string, city: string, instructor: InstructorDirectoryEntry) {
    this.openDirectorySelection(uf, city, instructor, instructor.id);
  }

  private openDirectorySelection(uf: string, city: string, point?: InstructorDirectoryEntry, instructorId = '') {
    this.cityScope = city;
    this.ufScope = uf;
    this.scopedLocation = `${city}, ${uf}`;
    this.requestedInstructorId = instructorId;
    this.filters = {
      location: this.scopedLocation,
      radius: null,
      category: '',
      transmission: '',
      vehicleAvailable: null,
      maxPrice: null,
      ordering: 'distance',
    };
    this.anyDistance = true;
    if (!point) { this.search(); return; }
    const revision = this.beginSearch();
    this.searched = true;
    this.loading = true;
    this.error = false;
    this.locationMessage = '';
    this.scrollToResults();
    this.searchFromPoint({
      id: '', label: this.scopedLocation, latitude: point.latitude, longitude: point.longitude,
      place_type: 'locality', city, uf, uf_resolution: 'RESOLVED', bbox: null,
    }, revision);
  }

  search() {
    if (!this.filters.location.trim()) return;
    if (this.cityScope && this.filters.location !== this.scopedLocation) this.clearCityScope();
    if (!this.anyDistance && (this.filters.radius === null || !Number.isInteger(this.filters.radius) || this.filters.radius < 1 || this.filters.radius > 5000)) {
      this.locationMessage = 'Informe um raio inteiro entre 1 e 5000 km ou selecione qualquer distância.';
      return;
    }
    const revision = this.beginSearch();
    this.searched = true;
    this.loading = true;
    this.error = false;
    this.filtersOpen = false;
    this.pendingLocation = null;
    this.confirmedUf = '';
    this.locationMessage = '';
    this.scrollToResults();

    this.geocodingRequest = this.api.geocode(this.filters.location).subscribe({
      next: (geocoding) => {
        if (revision !== this.searchRevision) return;
        const point = this.cityScope
          ? geocoding.results.find(candidate =>
              candidate.uf === this.ufScope &&
              candidate.city.toLocaleLowerCase('pt-BR') === this.cityScope.toLocaleLowerCase('pt-BR'))
          : geocoding.results[0];
        if (!point) { this.fail(); return; }
        this.acceptPoint(point, revision);
      },
      error: (response: HttpErrorResponse) => {
        if (revision !== this.searchRevision) return;
        this.items = [];
        this.loading = false;
        this.error = response.status !== 404;
        this.map.render([], null);
        this.changeDetector.detectChanges();
      },
    });
  }

  private acceptPoint(point:GeocodingResult, revision:number) {
    if (!point.uf) {
      this.pendingLocation = point;
      this.loading = false;
      this.locationMessage = 'A UF não foi determinada. Selecione e confirme a UF antes de continuar.';
      this.backToIntro();
      this.changeDetector.detectChanges();
      return;
    }
    this.searchFromPoint(point, revision);
  }

  confirmLocationUf() {
    if (!this.pendingLocation || !this.brazilUfs.includes(this.confirmedUf as typeof BRAZIL_UFS[number])) return;
    const point = {...this.pendingLocation, uf:this.confirmedUf};
    this.pendingLocation = null;
    this.locationMessage = `UF ${this.confirmedUf} confirmada por você para esta busca.`;
    this.loading = true;
    this.searched = true;
    this.scrollToResults();
    this.searchFromPoint(point, this.beginSearch());
  }

  private searchFromPoint(point:GeocodingResult, revision:number) {
        if (['neighborhood', 'district'].includes(point.place_type) && !this.radiusChoiceExplicit) {
          this.filters.radius = 10;
          this.anyDistance = false;
        }
        // A resolved city is an explicit locality search, even when an older link
        // contains only `local` and `uf` instead of the `cidade` query parameter.
        if (!this.cityScope && point.city && point.uf &&
            ['place', 'municipality', 'locality'].includes(point.place_type)) {
          this.cityScope = point.city;
          this.ufScope = point.uf;
          this.scopedLocation = point.label;
          this.filters.location = point.label;
        }
        this.map.focus(point.latitude, point.longitude, 12);
        this.suggestions = [];
        if (this.cityScope && point.uf !== this.ufScope) this.clearCityScope();
        void this.router.navigate([], {queryParams:{local:this.cityScope ? this.scopedLocation : point.label,uf:point.uf,cidade:this.cityScope || null,categoria:this.filters.category || null,raio:this.filters.radius ?? 'todos',...(this.cityScope ? {lat:point.latitude,lng:point.longitude} : {}),instrutor:this.requestedInstructorId || null},replaceUrl:true});
        const searchRequest = this.cityScope
          ? (this.requestedInstructorId
              ? this.api.search(point.latitude, point.longitude, this.filters, this.ufScope, this.cityScope, this.requestedInstructorId)
              : this.api.search(point.latitude, point.longitude, this.filters, this.ufScope, this.cityScope))
          : point.place_type === 'region' && !point.city
            ? this.api.search(point.latitude, point.longitude, this.filters, point.uf)
            : this.api.search(point.latitude, point.longitude, this.filters);
        this.searchRequest = searchRequest.subscribe({
          next: (response) => {
            if (revision !== this.searchRevision) return;
            this.items = response.results;
            this.selected = this.items.find(item => item.id === this.requestedInstructorId) ?? (this.items.length === 1 ? this.items[0] : null);
            this.loading = false;
            this.drawerOpen = false;
            this.showAllResults = !this.selected;
            this.map.render(this.items, this.selected?.id ?? null);
            if (!this.items.length && point.uf && this.searchHasNoRestrictiveFilters()) {
              const regionTypes = ['neighborhood', 'district', 'locality'];
              const isRegion = !!point.city && regionTypes.includes(point.place_type) &&
                point.label.split(',')[0].trim().toLocaleLowerCase('pt-BR') !== point.city.toLocaleLowerCase('pt-BR');
              this.offerInterest(revision, point.uf, point.city, isRegion ? point.label.split(',')[0].trim() : '');
            }
            this.changeDetector.detectChanges();
          },
          error: () => { if (revision === this.searchRevision) this.fail(); },
        });
  }

  suggest(query:string) { if(query.trim().length >= 3) this.locationQueries.next(query.trim()); else this.suggestions=[]; }
  choose(place:GeocodingResult) {
    const revision = this.beginSearch();
    this.clearCityScope();
    this.filters.location=place.label;
    this.suggestions=[];
    this.searched=true;
    this.loading=true;
    this.error=false;
    this.scrollToResults();
    this.acceptPoint(place, revision);
  }
  useMyLocation() {
    const revision = this.beginSearch();
    this.locationMessage='Localizando…';
    void this.location.currentPosition().then(position => {
      if (revision === this.searchRevision) this.searchFromCoordinates(position.latitude, position.longitude, revision);
    }).catch(() => {
      if (revision !== this.searchRevision) return;
      this.locationMessage='Localização não autorizada. Você pode continuar pela busca manual.';
      this.changeDetector.detectChanges();
    });
  }

  private searchFromCoordinates(latitude:number, longitude:number, revision=this.beginSearch()) {
    this.clearCityScope();
    if (!this.radiusChoiceExplicit) {
      this.filters.radius = 10;
      this.anyDistance = false;
    }
    this.locationMessage='Buscando instrutores próximos à localização autorizada.';
    this.searched=true;this.loading=true;this.error=false;this.scrollToResults();
    this.map.focus(latitude,longitude,12);
    this.searchRequest = this.api.search(latitude,longitude,this.filters).subscribe({
      next:response=>{if(revision!==this.searchRevision)return;this.items=response.results;this.selected=this.items.length===1?this.items[0]:null;this.loading=false;this.drawerOpen=false;this.showAllResults=this.items.length!==1;this.map.render(this.items,this.selected?.id??null);if(!this.items.length && this.searchHasNoRestrictiveFilters())this.offerInterest(revision);this.changeDetector.detectChanges()},
      error:()=>{if(revision===this.searchRevision)this.fail()},
    });
  }

  select(item: SearchInstructor) {
    this.selected = item;
    this.zoomMessage = '';
    this.showAllResults = false;
    this.drawerOpen = false;
    if (this.view === 'list') {
      this.view = 'map';
      setTimeout(() => this.map.refresh());
    }
    this.map.select(item.id);
  }

  zoomToSelected() {
    if (!this.selected) return;
    this.zoomMessage = this.map.zoomSelected() ? '' : 'Zoom máximo atingido. O mapa permanece no ponto público do instrutor selecionado.';
  }

  zoomOutFromSelected() {
    if (!this.selected) return;
    this.zoomMessage = this.map.zoomOutSelected() ? '' : 'Zoom mínimo atingido. O mapa permanece no ponto público do instrutor selecionado.';
  }

  directionsUrl(item: SearchInstructor): string {
    const parameters = new URLSearchParams({
      api: '1', destination: `${item.latitude},${item.longitude}`, travelmode: 'driving',
    });
    // Google Maps resolves the origin only after the visitor opens the link.
    return `https://www.google.com/maps/dir/?${parameters}`;
  }

  onMapWheel(event: WheelEvent) {
    if (!this.selected || event.deltaY === 0) return;
    const zoomIn = event.deltaY < 0;
    if (zoomIn ? this.map.atMaxZoom() : this.map.atMinZoom()) {
      event.preventDefault();
      this.zoomMessage = zoomIn
        ? 'Zoom máximo atingido. O mapa permanece no ponto público do instrutor selecionado.'
        : 'Zoom mínimo atingido. O mapa permanece no ponto público do instrutor selecionado.';
      this.changeDetector.markForCheck();
    } else {
      this.zoomMessage = '';
    }
  }

  showPublicPoint(item: SearchInstructor) {
    this.select(item);
    this.scrollToResults();
  }

  get visibleItems(): SearchInstructor[] {
    return this.showAllResults || !this.selected ? this.items : [this.selected];
  }

  get citySearchLabel(): string {
    return this.cityScope && this.ufScope ? `${this.cityScope}/${this.ufScope}` : '';
  }

  get interestLocationLabel(): string {
    if (!this.interestUf) return 'sua região';
    if (this.interestScope === 'UF') return this.interestUf;
    return `${this.interestScope === 'REGION' && this.interestRegion ? `${this.interestRegion}, ` : ''}${this.interestCity || 'sua cidade'}/${this.interestUf}`;
  }

  openResultList() {
    this.showAllResults = true;
  }

  toggleDrawer() {
    this.drawerOpen = !this.drawerOpen;
  }

  contact(item: SearchInstructor) {
    this.contactError='';
    this.api.whatsapp(item.id,item.offer_category,'search-card').subscribe({
      next: response => { void this.whatsapp.open(response.destination_url).catch(() => {
        this.contactError='Não foi possível abrir o WhatsApp agora.';this.changeDetector.detectChanges();
      }); },
      error: () => {this.contactError='Não foi possível abrir o WhatsApp agora.';this.changeDetector.detectChanges();},
    });
  }

  showAllCategories() {
    this.filters.category = '';
    this.search();
  }

  setView(view: 'map' | 'list') {
    this.view = view;
    this.drawerOpen = view === 'list';
    if (view === 'list') this.showAllResults = true;
    if (view === 'map') this.map.refresh();
  }

  increaseRadius() {
    if (this.filters.radius === null || this.filters.radius >= 5000) {
      this.setAnyDistance(true);
    } else {
      this.filters.radius = Math.min(5000, this.filters.radius * 2);
    }
    this.search();
  }

  setAnyDistance(enabled: boolean) {
    this.radiusChoiceExplicit = true;
    this.anyDistance = enabled;
    this.filters.radius = enabled ? null : 10;
  }

  backToIntro() {
    this.searched = false;
    if (!this.directoryStates.length && !this.directoryLoading) this.loadDirectory();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  private clearCityScope() {
    this.cityScope = '';
    this.ufScope = '';
    this.scopedLocation = '';
    this.requestedInstructorId = '';
  }

  initials(name: string) {
    return name
      .split(' ')
      .slice(0, 2)
      .map((part) => part[0])
      .join('');
  }

  photoUrl(path:string):string { return publicMediaUrl(path) ?? ''; }

  formatPrice(value:number):string { return new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(value)); }

  private scrollToResults() {
    setTimeout(() => {
      const target = document.getElementById('resultado-busca');
      if (!target) return;
      const header = document.querySelector<HTMLElement>('.topbar, .mobile-topbar');
      window.scrollTo({
        top: Math.max(0, window.scrollY + target.getBoundingClientRect().top - (header?.offsetHeight ?? 0) - 8),
        behavior: 'smooth',
      });
    });
  }

  private fail() {
    this.loading = false;
    this.error = true;
    this.items = [];
    this.map.render([], null);
    this.changeDetector.detectChanges();
  }

  private beginSearch():number {
    this.zoomMessage = '';
    this.interestDialogOpen = false;
    this.interestPolicy = null;
    this.interestSaved = false;
    this.geocodingRequest?.unsubscribe();
    this.searchRequest?.unsubscribe();
    return ++this.searchRevision;
  }

  ngOnDestroy() {
    this.mapElement?.nativeElement.removeEventListener('wheel', this.mapWheelListener, true);
    this.beginSearch();
    this.directoryRequest?.unsubscribe();
    this.suggestionsRequest.unsubscribe();
    this.map.destroy();
  }

  closeInterestDialog() { this.interestDialogOpen = false; }

  private searchHasNoRestrictiveFilters(): boolean {
    return !this.filters.category &&
      (this.filters.radius === null || (this.filters.radius === 10 && !this.radiusChoiceExplicit)) &&
      this.filters.maxPrice === null &&
      !this.filters.transmission && this.filters.vehicleAvailable === null;
  }

  private offerInterest(revision: number, uf = '', city = '', region = ''): void {
    this.interestUf = uf;
    this.interestCity = city;
    this.interestRegion = region;
    this.interestScope = region ? 'REGION' : city ? 'CITY' : 'UF';
    this.api.availabilityInterestPolicy().subscribe({
      next: policy => {
        if (revision !== this.searchRevision) return;
        this.interestPolicy = policy;
        this.interestDialogOpen = policy.enabled;
        this.changeDetector.detectChanges();
      },
      error: () => { if (revision === this.searchRevision) this.interestPolicy = null; },
    });
  }

  submitInterest() {
    if (!this.interestPolicy?.enabled || !this.interestUf ||
        (this.interestScope !== 'UF' && !this.interestCity.trim()) ||
        (this.interestScope === 'REGION' && !this.interestRegion.trim()) ||
        !this.interestConsent || this.interestSubmitting) return;
    this.interestSubmitting = true;
    this.interestError = '';
    this.api.submitAvailabilityInterest({
      scope: this.interestScope, city: this.interestCity, region: this.interestRegion,
      uf: this.interestUf, name: this.interestName, phone: this.interestPhone,
      birth_date: this.interestBirthDate, privacy_notice_version: this.interestPolicy.privacy_notice_version ?? '',
      consent_version: this.interestPolicy.consent_version ?? '', consent_granted: true,
      idempotency_key: this.interestKey,
    }).subscribe({
      next: response => {
        this.interestSubmitting = false;
        this.interestSaved = true;
        this.interestReference = response.id;
        this.interestName = this.interestPhone = this.interestBirthDate = '';
        this.interestConsent = false;
        this.interestKey = crypto.randomUUID();
        this.changeDetector.detectChanges();
      },
      error: () => {
        this.interestSubmitting = false;
        this.interestError = 'Não foi possível salvar seu contato. Confira os dados e tente novamente.';
        this.changeDetector.detectChanges();
      },
    });
  }
}
