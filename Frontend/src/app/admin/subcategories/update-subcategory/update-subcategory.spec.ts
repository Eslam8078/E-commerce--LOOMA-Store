import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { UpdateSubcategory } from './update-subcategory';

describe('UpdateSubcategory', () => {
  let component: UpdateSubcategory;
  let fixture: ComponentFixture<UpdateSubcategory>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
      imports: [UpdateSubcategory],
    }).compileComponents();

    fixture = TestBed.createComponent(UpdateSubcategory);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
