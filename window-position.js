function clamp(value, minimum, maximum) {
  return Math.round(
    Math.min(Math.max(value, minimum), Math.max(minimum, maximum)),
  );
}

export function popupBounds(source, pointer, width = 550, height = 760) {
  const screen = pointer?.screen;
  const hasScreen =
    screen &&
    Number.isFinite(screen.left) &&
    Number.isFinite(screen.top) &&
    Number.isFinite(screen.width) &&
    Number.isFinite(screen.height) &&
    screen.width > 0 &&
    screen.height > 0;
  const area = hasScreen
    ? screen
    : {
        left: Number.isFinite(source.left) ? source.left : 0,
        top: Number.isFinite(source.top) ? source.top : 0,
        width: Number.isFinite(source.width) ? source.width : width,
        height: Number.isFinite(source.height) ? source.height : height,
      };
  // Never open taller or wider than the display it belongs to.
  width = Math.min(width, Math.max(200, Math.round(area.width)));
  height = Math.min(height, Math.max(200, Math.round(area.height)));
  const fallbackX = area.left + 32;
  const fallbackY = area.top + 80;
  const desiredX = Number.isFinite(pointer?.x) ? pointer.x + 16 : fallbackX;
  const desiredY = Number.isFinite(pointer?.y) ? pointer.y + 16 : fallbackY;
  return {
    left: clamp(desiredX, area.left, area.left + area.width - width),
    top: clamp(desiredY, area.top, area.top + area.height - height),
    width,
    height,
  };
}
