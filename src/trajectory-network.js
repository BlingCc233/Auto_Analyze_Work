// Directed checkpoint network. Directions are separate states so a return leg
// cannot reverse on the carriageway or switch roads away from an interchange.
export const TRAJECTORY_NODES = [
 ['g-entry','g6','高速入口','entry'],
 ['g-chaoyang-out','g6','朝阳互通立交区','road'],
 ['g-east-out','g6','西宁东收费站','toll'],
 ['g-haidong-out','g6','海东主线收费站','toll'],
 ['g-pingan','g6','平安收费站','toll'],
 ['g-haidong-back','g6','海东主线收费站','toll'],
 ['g-east-back','g6','西宁东收费站','toll'],
 ['g-chaoyang-back','g6','朝阳互通立交区','road'],
 ['g-home','g6','柴达木路高速路口','exit'],
 ['s-entry','s101','韵家口匝道入口','entry'],
 ['s-main-out','s101','互助主线收费站','toll'],
 ['s-tang-out','s101','塘川匝道','ramp'],
 ['s-south-out','s101','互助南收费站','toll'],
 ['s-east','s101','互助东收费站','toll'],
 ['s-south-back','s101','互助南收费站','toll'],
 ['s-tang-back','s101','塘川匝道','ramp'],
 ['s-main-back','s101','互助主线收费站','toll'],
 ['s-exit','s101','韵家口匝道出口','exit'],
 ['w-entry','west','高速入口','entry'],
 ['w-direction','west','西宁西方向','road'],
 ['w-tunnel-out','west','大酉山隧道（右幅）','tunnel'],
 ['w-xigang-out','west','西钢匝道','ramp'],
 ['w-toll','west','西宁西收费站','toll'],
 ['w-xigang-back','west','西钢匝道','ramp'],
 ['w-tunnel-back','west','大酉山隧道（左幅）','tunnel'],
 ['w-exit','west','西过境出口','exit'],
].map(([id,road,place,scene])=>({id,road,place,scene}));
export const TRAJECTORY_CHAINS = [
 ['g-entry','g-chaoyang-out','g-east-out','g-haidong-out','g-pingan','g-haidong-back','g-east-back','g-chaoyang-back','g-home'],
 ['s-entry','s-main-out','s-tang-out','s-south-out','s-east','s-south-back','s-tang-back','s-main-back','s-exit'],
 ['w-entry','w-direction','w-tunnel-out','w-xigang-out','w-toll','w-xigang-back','w-tunnel-back','w-exit'],
];
// Route changes occur through the common interchange/connection area.
export const TRAJECTORY_CONNECTIONS = [
 ['g-chaoyang-out','w-entry'],['g-chaoyang-back','w-entry'],['w-exit','g-chaoyang-out'],['s-exit','g-chaoyang-back'],
 ['g-chaoyang-out','s-entry'],['g-east-back','s-entry'],['g-home','s-entry'],
 ['s-exit','g-east-out'],['s-exit','g-home'],['s-exit','w-entry'],
 ['g-home','w-entry'],['w-exit','g-entry'],['w-exit','s-entry'],
];
export function canonicalTrajectoryPlace(place=''){
 return String(place||'').replace(/西宁东收费口/g,'西宁东收费站').replace(/海东收费站(?:入口|出口)?/g,'海东主线收费站').replace(/朝阳立交/g,'朝阳互通立交区').replace(/互助匝道入口/g,'韵家口匝道入口').replace(/互助匝道出口/g,'韵家口匝道出口').replace(/同仁路口驶入高速/g,'高速入口').replace(/塘川收费站/g,'塘川匝道').replace(/西钢出口/g,'西钢匝道');
}
