import { HttpClient, HttpParams } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import type { ApiSuccessEnvelope } from '@revlog/shared-types';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { environment } from '../../../environments/environment';

@Injectable({
  providedIn: 'root',
})
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiBaseUrl.replace(/\/$/, '');

  get<T>(
    path: string,
    query?: Record<string, string | number | boolean | undefined>,
  ): Observable<T> {
    let params = new HttpParams();
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          params = params.set(key, String(value));
        }
      }
    }

    return this.http
      .get<ApiSuccessEnvelope<T>>(`${this.baseUrl}${path}`, { params })
      .pipe(map((envelope) => envelope.data));
  }

  post<T, B = unknown>(path: string, body: B): Observable<T> {
    return this.http
      .post<ApiSuccessEnvelope<T>>(`${this.baseUrl}${path}`, body)
      .pipe(map((envelope) => envelope.data));
  }

  put<T, B = unknown>(path: string, body: B): Observable<T> {
    return this.http
      .put<ApiSuccessEnvelope<T>>(`${this.baseUrl}${path}`, body)
      .pipe(map((envelope) => envelope.data));
  }

  patch<T, B = unknown>(path: string, body: B): Observable<T> {
    return this.http
      .patch<ApiSuccessEnvelope<T>>(`${this.baseUrl}${path}`, body)
      .pipe(map((envelope) => envelope.data));
  }

  delete<T>(path: string): Observable<T> {
    return this.http
      .delete<ApiSuccessEnvelope<T>>(`${this.baseUrl}${path}`)
      .pipe(map((envelope) => envelope.data));
  }
}
