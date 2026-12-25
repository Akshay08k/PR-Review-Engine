import { Routes } from '@angular/router';
import { RepositoryDashboardComponent } from './features/repositories/repository-dashboard.component';
import { PrReviewDashboardComponent } from './features/review-detail/pr-review-dashboard.component';

export const routes: Routes = [
  { path: '', component: RepositoryDashboardComponent },
  { path: 'reviews/:prRevisionId', component: PrReviewDashboardComponent },
  { path: '**', redirectTo: '' },
];
