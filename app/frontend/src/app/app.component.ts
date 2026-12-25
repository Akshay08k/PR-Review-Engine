import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { PrReviewApiService } from './core/pr-review-api.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
})
export class AppComponent implements OnInit {
  private readonly api = inject(PrReviewApiService);

  apiStatus: 'checking' | 'connected' | 'offline' = 'checking';

  ngOnInit(): void {
    this.api.checkHealth().subscribe({
      next: () => {
        this.apiStatus = 'connected';
      },
      error: () => {
        this.apiStatus = 'offline';
      },
    });
  }
}
