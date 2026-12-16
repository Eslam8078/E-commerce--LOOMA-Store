import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';

import { roleGuard } from './role-guard';
import { AuthService } from '../services/auth.service';
import { UserRole } from '../models/user.model';

describe('roleGuard', () => {
  let createdWith: unknown[] = [];

  function runGuard(options: { authenticated: boolean; role: UserRole | null; allowed: UserRole[] }) {
    createdWith = [];
    const router = {
      url: '/',
      createUrlTree: (...args: unknown[]) => {
        createdWith = args;
        return { redirected: true } as unknown as UrlTree;
      },
    };

    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: () => options.authenticated,
            getUser: () => (options.role ? { role: options.role } : null),
          },
        },
        { provide: Router, useValue: router },
      ],
    });

    return TestBed.runInInjectionContext(() => {
      const guard = roleGuard(options.allowed);
      return guard({} as never, {} as never);
    });
  }

  it('lets a user with the required role through', () => {
    expect(runGuard({ authenticated: true, role: 'admin', allowed: ['admin'] })).toBe(true);
  });

  it('sends a signed-in user without the role to the forbidden page', () => {
    const result = runGuard({ authenticated: true, role: 'customer', allowed: ['admin'] });

    expect(result).not.toBe(true);
    expect(createdWith[0]).toEqual(['/forbidden']);
  });

  it('sends a visitor to the login page', () => {
    const result = runGuard({ authenticated: false, role: null, allowed: ['admin'] });

    expect(result).not.toBe(true);
    expect(createdWith[0]).toEqual(['/auth/login']);
  });
});
