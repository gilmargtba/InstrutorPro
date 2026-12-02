import { GoogleMapProvider } from './google-map.provider';

describe('GoogleMapProvider public point selection', () => {
  it('moves to the published point and allows street-level zoom', () => {
    const provider = new GoogleMapProvider();
    const map = jasmine.createSpyObj<google.maps.Map>('Map', ['panTo', 'getZoom', 'setZoom']);
    map.getZoom.and.returnValue(12);
    const point = { lat: -18.01, lng: -49.37 };
    const marker = { content: document.createElement('span'), position: point };
    Object.assign(provider, { map, markers: new Map([['instructor', marker]]) });

    provider.select('instructor');

    expect(map.panTo).toHaveBeenCalledWith(point);
    expect(map.setZoom).toHaveBeenCalledWith(16);
    expect(marker.content.classList.contains('selected')).toBeTrue();
  });

  it('keeps the selected public point centered when zooming and stops at the limit', () => {
    const provider = new GoogleMapProvider();
    const map = jasmine.createSpyObj<google.maps.Map>('Map', ['getZoom', 'setZoom', 'setCenter']);
    const point = {lat: -15.54, lng: -47.34};
    Object.assign(provider, {map, markers: new Map([['instructor', {position: point}]]), selectedId: 'instructor'});
    map.getZoom.and.returnValue(17);
    expect(provider.zoomSelected()).toBeTrue();
    expect(map.setCenter).toHaveBeenCalledWith(point);
    expect(map.setZoom).toHaveBeenCalledWith(18);
    map.getZoom.and.returnValue(18);
    expect(provider.zoomSelected()).toBeFalse();
    expect(map.setZoom).toHaveBeenCalledTimes(1);
  });

  it('zooms out around the selected public point and stops at the minimum', () => {
    const provider = new GoogleMapProvider();
    const map = jasmine.createSpyObj<google.maps.Map>('Map', ['getZoom', 'setZoom', 'setCenter']);
    const point = {lat: -15.54, lng: -47.34};
    Object.assign(provider, {map, markers: new Map([['instructor', {position: point}]]), selectedId: 'instructor'});
    map.getZoom.and.returnValue(16);
    expect(provider.zoomOutSelected()).toBeTrue();
    expect(map.setCenter).toHaveBeenCalledWith(point);
    expect(map.setZoom).toHaveBeenCalledWith(15);
    map.getZoom.and.returnValue(4);
    expect(provider.zoomOutSelected()).toBeFalse();
    expect(map.setZoom).toHaveBeenCalledTimes(1);
  });

  it('releases the old selection before focusing a new search area', () => {
    const provider = new GoogleMapProvider();
    const map = jasmine.createSpyObj<google.maps.Map>('Map', ['setCenter', 'setZoom', 'getZoom']);
    map.getZoom.and.returnValue(12);
    Object.assign(provider, {map, selectedId: 'previous-instructor'});
    provider.focus(-18.01, -49.37, 12);
    expect((provider as unknown as {selectedId: string | null}).selectedId).toBeNull();
    expect(map.setCenter).toHaveBeenCalledWith({lat: -18.01, lng: -49.37});
    expect(map.setZoom).toHaveBeenCalledWith(12);
    expect(provider.atMinZoom()).toBeFalse();
    map.getZoom.and.returnValue(4);
    expect(provider.atMinZoom()).toBeTrue();
  });
});
