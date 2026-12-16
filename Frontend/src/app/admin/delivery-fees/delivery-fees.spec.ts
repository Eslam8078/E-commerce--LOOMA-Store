import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { DeliveryFees } from './delivery-fees';

describe('DeliveryFees', () => {
  let component: DeliveryFees;
  let fixture: ComponentFixture<DeliveryFees>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
      imports: [DeliveryFees],
    }).compileComponents();
    fixture = TestBed.createComponent(DeliveryFees);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
