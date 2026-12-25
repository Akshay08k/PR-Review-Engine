import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { AppComponent } from './app.component';
import { PrReviewApiService } from './core/pr-review-api.service';

describe('AppComponent', () => {
  const mockApi = {
    checkHealth: () => of({ status: 'ok', service: 'pr-review-engine-api' }),
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([]),
        { provide: PrReviewApiService, useValue: mockApi },
      ],
    }).compileComponents();
  });

  it('creates the app shell and marks API connected', () => {
    const fixture = TestBed.createComponent(AppComponent);
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.brand')?.textContent).toContain(
      'PR Review Engine',
    );
    expect(compiled.querySelector('.api-status')?.textContent).toContain(
      'API Connected',
    );
  });
});
