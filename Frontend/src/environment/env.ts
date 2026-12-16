// Development environment.
//
// This file is committed on purpose: without it the project does not build,
// because every service imports `environment` from here.
export const environment = {
  production: false,
  // Express API (Backend/) running locally.
  apiURL: 'http://localhost:3000/api',
  // Origin the API serves uploaded images from.
  staticURL: 'http://localhost:3000',
  supportEmail: 'support@your-domain.com',
};
