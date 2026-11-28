import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';

import { InstructorSearchProvider, SearchInstructor } from '../../demo/instructor-search.provider';
import { InstructorQuizComponent } from './instructor-quiz.component';

describe('InstructorQuizComponent', () => {
  const city = {name: 'Goiatuba', count: 1, instructors: [{
    id: 'profile-1', display_name: 'Instrutora Teste', latitude: -18.01, longitude: -49.37,
  }]};
  const instructor: SearchInstructor = {
    id: 'profile-1', display_name: 'Instrutora Teste', latitude: -18.01, longitude: -49.37,
    distance_km: 0, categories: ['B'], offer_category: 'B', transmission: 'AUTOMATIC',
    vehicle_available: true, price_amount: 90, price_from: false, duration_minutes: 50,
    vehicle: null, availability_summary: '', demo: false, profile_photo_url: null,
    verified_claims: [], city: 'Goiatuba', uf: 'GO',
  };
  let search: jasmine.Spy;

  beforeEach(async () => {
    search = jasmine.createSpy('search').and.returnValue(of({count: 1, results: [instructor]}));
    await TestBed.configureTestingModule({
      imports: [InstructorQuizComponent],
      providers: [
        provideRouter([]),
        {provide: InstructorSearchProvider, useValue: {
          states: () => of({states: [{uf: 'GO', count: 1, search_location: 'Goiatuba', cities: [city]}]}),
          search,
        }},
      ],
    }).compileComponents();
  });

  it('uses only public city, category, transmission, vehicle and price filters', () => {
    const fixture = TestBed.createComponent(InstructorQuizComponent);
    const quiz = fixture.componentInstance;
    quiz.uf = 'GO';
    quiz.city = 'Goiatuba';
    quiz.category = 'B';
    quiz.transmission = 'AUTOMATIC';
    quiz.vehicle = 'yes';
    quiz.maxPrice = 100;
    quiz.findInstructors();
    fixture.detectChanges();

    expect(search).toHaveBeenCalledOnceWith(-18.01, -49.37, {
      location: 'Goiatuba, GO', radius: null, category: 'B', transmission: 'AUTOMATIC',
      vehicleAvailable: true, maxPrice: 100, ordering: 'price',
    }, 'GO', 'Goiatuba');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Por que apareceu');
    expect((fixture.nativeElement as HTMLElement).querySelector('a[href="/aluno/instrutores/profile-1"]')).not.toBeNull();
  });

  it('does not call the search API for a city outside the published directory', () => {
    const quiz = TestBed.createComponent(InstructorQuizComponent).componentInstance;
    quiz.uf = 'GO';
    quiz.city = 'Outra cidade';
    quiz.category = 'B';
    quiz.findInstructors();
    expect(search).not.toHaveBeenCalled();
    expect(quiz.searchError()).toBeTrue();
  });

  it('discards a late response after the visitor changes an answer', () => {
    const pending = new Subject<{count:number; results:SearchInstructor[]}>();
    search.and.returnValue(pending.asObservable());
    const quiz = TestBed.createComponent(InstructorQuizComponent).componentInstance;
    quiz.uf = 'GO';
    quiz.city = 'Goiatuba';
    quiz.category = 'B';
    quiz.findInstructors();
    quiz.category = 'A';
    quiz.resetResults();
    pending.next({count: 1, results: [instructor]});
    expect(quiz.results()).toEqual([]);
    expect(quiz.searched()).toBeFalse();
  });

  it('keeps conversation preferences on the device without sending them as search filters', () => {
    const fixture = TestBed.createComponent(InstructorQuizComponent);
    const quiz = fixture.componentInstance;
    quiz.uf = 'GO';
    quiz.city = 'Goiatuba';
    quiz.category = 'B';
    quiz.period.set('morning');
    quiz.goal.set('confidence');
    quiz.findInstructors();

    expect(search).toHaveBeenCalledOnceWith(-18.01, -49.37, {
      location: 'Goiatuba, GO', radius: null, category: 'B', transmission: '',
      vehicleAvailable: null, maxPrice: null, ordering: 'price',
    }, 'GO', 'Goiatuba');
    expect(quiz.contactMessage()).toContain('ganhar confiança ao dirigir');
    expect(quiz.contactMessage()).toContain('Prefiro aulas pela manhã');
    fixture.detectChanges();
    const message = (fixture.nativeElement as HTMLElement).querySelector<HTMLTextAreaElement>('textarea[readonly]');
    expect(message?.value).toContain('Prefiro aulas pela manhã');
    quiz.period.set('evening');
    fixture.detectChanges();
    expect(quiz.searched()).toBeTrue();
    expect(quiz.contactMessage()).toContain('Prefiro aulas à noite');
    expect(message?.value).toContain('Prefiro aulas à noite');
  });

  it('copies the suggested message only after an explicit click', async () => {
    const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = jasmine.createSpy('writeText').and.resolveTo();
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {writeText}});
    try {
      const quiz = TestBed.createComponent(InstructorQuizComponent).componentInstance;
      quiz.uf = 'GO';
      quiz.city = 'Goiatuba';
      quiz.category = 'B';
      const textarea = document.createElement('textarea');
      expect(writeText).not.toHaveBeenCalled();
      await quiz.copyMessage(textarea);
      expect(writeText).toHaveBeenCalledOnceWith(quiz.contactMessage());
      expect(quiz.copyStatus()).toContain('copiada');
    } finally {
      if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
});
