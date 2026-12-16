import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';

import { authGuard } from './auth-guard';
import { AuthService } from '../services/auth.service';

describe('authGuard', () => {
  let createdWith: unknown[] = [];

  function runGuard(authenticated: boolean) {
    createdWith = [];
    const router = {
      url: '/dashboard',
      createUrlTree: (...args: unknown[]) => {
        createdWith = args;
        return { redirected: true } as unknown as UrlTree;
      },
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { isAuthenticated: () => authenticated } },
        { provide: Router, useValue: router },
      ],
    });

    return TestBed.runInInjectionContext(() => authGuard({} as never, {} as never));
  }

  it('lets a signed-in user through', () => {
    expect(runGuard(true)).toBe(true);
  });

  it('sends a visitor to the login page and remembers where they were going', () => {
    const result = runGuard(false);

    expect(result).not.toBe(true);
    expect(createdWith[0]).toEqual(['/auth/login']);
    expect(createdWith[1]).toEqual({ queryParams: { returnUrl: '/dashboard' } });
  });
});
