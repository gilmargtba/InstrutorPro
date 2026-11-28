import { Routes } from '@angular/router';
import { HomeComponent } from './features/home/home.component';
import { ClinicDemoComponent, DemandDemoComponent, InstructorDashboardComponent, JourneyComponent, MatchingComponent, ServiceDiscoveryComponent, StudentDemandComponent } from './features/demo/demo-pages.component';
import { PublicInstructorProfileComponent } from './features/demo/public-instructor-profile.component';
import { LessonRequestComponent } from './features/demo/lesson-request.component';
import { InstructorMapComponent } from './features/demo/instructor-map.component';
import { InstructorQuizComponent } from './features/demo/instructor-quiz.component';
import { NoInstructorComponent } from './features/demo/no-instructor.component';
import { InstructorNationalMapComponent } from './features/demo/instructor-national-map.component';
import { InstructorOnboardingComponent } from './features/demo/instructor-onboarding.component';
import { StudentMarketplaceComponent } from './features/demo/student-marketplace.component';
import { InstructorEntryComponent, InstructorPortalComponent, InstructorStatusComponent, LoginComponent, StudentDashboardComponent, StudentEntryComponent } from './features/demo/marketplace-entry.component';
import { InstructorPerformanceComponent, InstructorPlanComponent, InstructorSaasDashboardComponent, LegalPlaceholderComponent } from './features/professional/saas-pages.component';
import { LessonPackagesComponent } from './features/professional/lesson-packages.component';
import { environment } from '../environments/environment';
import { AccountPrivacyComponent, MyAccountComponent, PrivacyPolicyComponent } from './features/account/account-privacy.component';
import { LegalTermsComponent } from './features/account/legal-terms.component';
import { RealRegistrationComponent } from './features/account/real-registration.component';
import { RealInstructorOnboardingComponent } from './features/account/real-instructor-onboarding.component';
import { PasswordResetConfirmComponent, PasswordResetRequestComponent } from './features/account/password-reset.component';
import { ProfessionalVerificationComponent } from './features/account/professional-verification.component';
import { MobileStudentHomeComponent } from './features/home/mobile-student-home.component';
import { AppDownloadComponent } from './features/home/app-download.component';
import { CFCDashboardComponent, CFCEntryComponent, CFCInstructorActivationComponent, CFCUnavailableComponent, ProfessionalLandingComponent } from './features/cfc/cfc-pages.component';
import { BlogIndexComponent, InstructorGuideComponent } from './features/blog/blog-pages.component';

const webRoutes: Routes = [
  { path:'', component:HomeComponent, title:'InstrutorProCNH — Sua jornada para a CNH' },
  { path:'baixar-app', component:AppDownloadComponent, title:'Instalar app — InstrutorProCNH' },
  { path:'blog', component:BlogIndexComponent, title:'Blog — InstrutorProCNH' },
  { path:'blog/como-ser-instrutor-autonomo', component:InstructorGuideComponent, title:'Como começar como instrutor de trânsito autônomo — InstrutorProCNH' },
  { path:'entrar', component:LoginComponent, title:'Entrar — InstrutorProCNH' },
  { path:'recuperar-senha', component:PasswordResetRequestComponent, title:'Recuperar senha — InstrutorProCNH' },
  { path:'redefinir-senha', component:PasswordResetConfirmComponent, title:'Redefinir senha — InstrutorProCNH' },
  { path:'aluno/jornada', component:JourneyComponent, title:'Minha Jornada CNH — InstrutorProCNH' },
  { path:'aluno/painel', component:StudentDashboardComponent, title:'Painel do aluno — InstrutorProCNH' },
  { path:'aluno/servicos', component:ServiceDiscoveryComponent, title:'Encontre serviços — InstrutorProCNH' },
  { path:'aluno/instrutores', component:InstructorNationalMapComponent, title:'Instrutores no Brasil — InstrutorProCNH' },
  { path:'aluno/quiz', component:InstructorQuizComponent, title:'Busca guiada de instrutores — InstrutorProCNH' },
  { path:'aluno/instrutores/mapa', component:InstructorMapComponent, title:'Mapa local de instrutores — InstrutorProCNH' },
  { path:'aluno/sem-instrutor', component:NoInstructorComponent, title:'Sem instrutor na região? — InstrutorProCNH' },
  { path:'aluno/instrutores/:id', component:PublicInstructorProfileComponent, title:'Perfil do instrutor — InstrutorProCNH' },
  { path:'aluno/solicitar', component:LessonRequestComponent, title:'Solicitar aula — InstrutorProCNH' },
  { path:'profissional', component:ProfessionalLandingComponent, title:'Área profissional — InstrutorProCNH' },
  { path:'cfc/cadastro', component:environment.cfcEnabled?CFCEntryComponent:CFCUnavailableComponent, title:'CFC e autoescola — InstrutorProCNH' },
  { path:'cfc', component:environment.cfcEnabled?CFCDashboardComponent:CFCUnavailableComponent, title:'CFC e autoescola — InstrutorProCNH' },
  { path:'cfc/ativar-instrutor', component:environment.cfcEnabled?CFCInstructorActivationComponent:CFCUnavailableComponent, title:'CFC e autoescola — InstrutorProCNH' },
  { path:'instrutor', component:InstructorSaasDashboardComponent, title:'Visão geral do instrutor — InstrutorProCNH' },
  { path:'instrutor/desempenho', component:InstructorPerformanceComponent, title:'Desempenho — InstrutorProCNH' },
  { path:'instrutor/plano', component:InstructorPlanComponent, title:'Meu plano — InstrutorProCNH' },
  { path:'instrutor/pacotes', component:LessonPackagesComponent, title:'Meus pacotes — InstrutorProCNH' },
  { path:'privacidade', component:PrivacyPolicyComponent, title:'Política de Privacidade — InstrutorProCNH' },
  { path:'minha-conta', component:MyAccountComponent, title:'Meus dados — InstrutorProCNH' },
  { path:'minha-conta/privacidade', component:AccountPrivacyComponent, title:'Privacidade e meus dados — InstrutorProCNH' },
  { path:'termos', redirectTo:'termos/aluno', pathMatch:'full' },
  { path:'termos/aluno', component:LegalTermsComponent, data:{audience:'student'}, title:'Termos do Aluno — InstrutorProCNH' },
  { path:'termos/instrutor', component:LegalTermsComponent, data:{audience:'instructor'}, title:'Termos do Instrutor — InstrutorProCNH' },
  { path:'cadastro/aluno', component:RealRegistrationComponent, data:{role:'STUDENT'}, title:'Criar conta de aluno — InstrutorProCNH' },
  { path:'cadastro/instrutor', component:RealRegistrationComponent, data:{role:'INSTRUCTOR'}, title:'Criar conta de instrutor — InstrutorProCNH' },
  { path:'profissional/instrutor/onboarding', component:environment.production?RealInstructorOnboardingComponent:InstructorOnboardingComponent, title:'Cadastro profissional — InstrutorProCNH' },
  { path:'contato-privacidade', component:LegalPlaceholderComponent, title:'Contato de privacidade — InstrutorProCNH' },
  { path:'profissional/instrutor/status', component:InstructorStatusComponent, title:'Status do instrutor — InstrutorProCNH' },
  { path:'profissional/instrutor/verificacao', component:ProfessionalVerificationComponent, title:'Verificação profissional — InstrutorProCNH' },
  ...(environment.production ? [] : [
    { path:'aluno', component:StudentEntryComponent, title:'Aluno — InstrutorProCNH' },
    { path:'profissional/instrutor/entrada', component:InstructorEntryComponent, title:'Cadastro do instrutor — InstrutorProCNH' },
    { path:'profissional/instrutor', component:InstructorPortalComponent, title:'Painel do instrutor — InstrutorProCNH' },
    { path:'aluno/matching', component:MatchingComponent, title:'Matching demonstrativo — InstrutorProCNH' },
    { path:'aluno/demanda', component:StudentMarketplaceComponent, title:'Demanda demonstrativa — InstrutorProCNH' },
    { path:'aluno/cadastro-demo', component:StudentMarketplaceComponent, title:'Cadastro do aluno DEMO — InstrutorProCNH' },
    { path:'aluno/clinicas', component:ClinicDemoComponent, title:'Clínicas e exames — InstrutorProCNH' },
    { path:'profissional/demanda', component:DemandDemoComponent, title:'Mapa de demanda — InstrutorProCNH' },
  ]),
  { path:'**', redirectTo:'' },
];

export const mobileRoutes: Routes = [
  { path: '', component: MobileStudentHomeComponent, title: 'Encontre instrutores — InstrutorProCNH' },
  { path: 'aluno/instrutores', redirectTo: 'aluno/instrutores/mapa', pathMatch: 'full' },
  { path: 'aluno/quiz', component: InstructorQuizComponent, title: 'Busca guiada de instrutores — InstrutorProCNH' },
  { path: 'aluno/instrutores/mapa', component: InstructorMapComponent, title: 'Buscar instrutores — InstrutorProCNH' },
  { path: 'aluno/sem-instrutor', component: NoInstructorComponent, title: 'Sem instrutor na região? — InstrutorProCNH' },
  { path: 'aluno/instrutores/:id', component: PublicInstructorProfileComponent, title: 'Perfil do instrutor — InstrutorProCNH' },
  { path: 'privacidade', component: PrivacyPolicyComponent, title: 'Política de Privacidade — InstrutorProCNH' },
  { path: '**', redirectTo: '' },
];

export const routes: Routes = environment.mobile ? mobileRoutes : webRoutes;
