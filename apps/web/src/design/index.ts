// OTTO 디자인 부품 — docs/design.md §3. 화면은 이 부품과 tokens.css 만으로 짠다.
// CSS 는 main.tsx 가 design/design.css 하나로 불러온다(토큰·글자·움직임·바탕·부품).
export { Page, Masthead, Chapter } from "./page.tsx";
export { Row, SwipeRow, type SwipeAction } from "./row.tsx";
export { Lead, WordLink, WordLinks, Button, EmptyLine, SlotLine, Receipt, splitFirstSentence, type WordLinkProps } from "./words.tsx";
export { Field } from "./field.tsx";
export { Progress, DotRow, Spark, Numeral, GrainDot, GRAINS, grainVar, type Grain } from "./marks.tsx";
export { LensRail, Scale, nextItem, railScrollTo, scaleIndexAt, type RailItem } from "./rails.tsx";
export { Sheet, Stage, pickDetent, DETENTS, type Detent } from "./sheet.tsx";
export { OttoDot, Wordmark, type OttoState } from "./otto-dot.tsx";
export { Icon, ICON_SET, PlaceIcon, type IconId, type PlaceIconId } from "./icon.tsx";
export { MOTION, SPRING, animateSpring, stepSpring, atRest, prefersReducedMotion, type MotionName } from "./spring.ts";
export { GESTURE, rubberBand, clampRubber, shouldCommit, lockAxis, VelocityTracker, createDrag, type DragInfo } from "./gesture.ts";
