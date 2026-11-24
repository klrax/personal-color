// A sideways pager that follows the finger (D7, user 2026-11-02). All pages sit in one row, each at its
// own place; the row slides to the selected page, on a swipe or a tab tap. A sideways drag moves the row
// with the finger; on release it slides on to the neighbour (dragged far enough, or flicked) or back.
// Past the first or last page the drag is damped, a soft rubber-band edge. Vertical drags stay with the
// screen's scrolling. Pages never change places, so nothing is re-centred after a slide (that flashed
// the wrong page on the iPhone). The selected page stays in the normal layout and gives the pager its
// height; the others sit beside it at their places (measured heights stayed at their first, empty
// value on the iPhone and cut everything off). A pager inside another one
// claims the drags made on it (React Native offers a move to the innermost responder first). Prototype:
// the swipe track in components/color-categories.tsx.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';

// Dragged at least this far (the prototype's SWIPE_COMMIT_PX), or flicked faster than FLICK, turns the page.
const SWIPE_PX = 48;
const FLICK = 0.5; // px per ms
const EDGE_RESISTANCE = 0.35;

export const isSideways = (dx: number, dy: number) => Math.abs(dx) > 12 && Math.abs(dx) > 2 * Math.abs(dy);
// −1 (to the previous page), 0 (stay) or +1 (to the next), from where the drag ended.
export const pageTurn = (dx: number, vx = 0) => (Math.abs(dx) >= SWIPE_PX || Math.abs(vx) >= FLICK ? (dx < 0 ? 1 : -1) : 0);
// The drag as drawn: damped where there's no page to go to.
export const dragOffset = (dx: number, hasPrev: boolean, hasNext: boolean) => ((dx > 0 && !hasPrev) || (dx < 0 && !hasNext) ? dx * EDGE_RESISTANCE : dx);

type Props = {
  count: number;
  index: number; // the selected page
  onIndex: (index: number) => void;
  page: (index: number) => ReactNode;
  // Every page at least this tall, so a short page (one row of swatches) still gives a finger room to
  // swipe (user, 2026-11-02); the space under its content swipes too.
  minHeight?: number;
  testID?: string;
};

export function SwipePager({ count, index, onIndex, page, minHeight = 0, testID }: Props) {
  const [width, setWidth] = useState(0);
  const [offset] = useState(() => new Animated.Value(0));
  // The gesture handlers are made once; they read the latest props through this ref.
  const latest = useRef({ width, index, count, onIndex });
  useLayoutEffect(() => {
    latest.current = { width, index, count, onIndex };
  });
  // Slide to the selected page whenever it changes (a swipe, or a tab tap); jump there on first layout.
  const laidOut = useRef(false);
  useLayoutEffect(() => {
    if (width === 0) return;
    if (!laidOut.current) {
      laidOut.current = true;
      offset.setValue(-index * width);
      return;
    }
    Animated.timing(offset, { toValue: -index * width, duration: 220, useNativeDriver: true }).start();
  }, [index, width, offset]);

  // PanResponder measures the drag from where it took the gesture over, not from where the finger came
  // down; the distance already moved by then is added back, or a fast swipe (or a busy frame) loses
  // most of its length.
  const before = useRef(0);
  const responder = useMemo(() => {
    const back = () => {
      const { width: w, index: at } = latest.current;
      Animated.timing(offset, { toValue: -at * w, duration: 180, useNativeDriver: true }).start();
    };
    // The handlers read `latest` only when a gesture fires, never while rendering; the lint rule can't
    // tell that from PanResponder.create.
    // eslint-disable-next-line react-hooks/refs
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => {
        before.current = g.dx;
        return isSideways(g.dx, g.dy);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => offset.stopAnimation(),
      onPanResponderMove: (_, g) => {
        const { width: w, index: at, count: n } = latest.current;
        offset.setValue(-at * w + dragOffset(before.current + g.dx, at > 0, at < n - 1));
      },
      onPanResponderRelease: (_, g) => {
        const { index: at, count: n, onIndex: select } = latest.current;
        const target = Math.max(0, Math.min(n - 1, at + pageTurn(before.current + g.dx, g.vx)));
        if (target !== at) select(target);
        else back();
      },
      onPanResponderTerminate: back,
    });
  }, [offset]);

  return (
    <View
      {...responder.panHandlers}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={styles.viewport}
      testID={testID}>
      {width > 0 ? (
        <Animated.View style={[styles.row, { width: count * width, transform: [{ translateX: offset }] }]}>
          {Array.from({ length: count }, (_, at) => (
            <View
              key={at}
              style={at === index ? { width, minHeight, marginLeft: index * width } : [styles.beside, { left: at * width, width, minHeight }]}>
              {page(at)}
            </View>
          ))}
        </Animated.View>
      ) : (
        // Before the first layout: the selected page alone, so the section has a height from the start.
        <View style={{ minHeight }}>{page(index)}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  // Always its parent's full width: in a centring parent it would otherwise size to its own row of pages
  // (count × its width), measure that, and grow without end.
  viewport: { overflow: 'hidden', alignSelf: 'stretch' },
  row: { alignItems: 'flex-start' },
  beside: { position: 'absolute', top: 0 },
});
