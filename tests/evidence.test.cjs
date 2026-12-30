'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),e=require('../dist/evidence.js');
test('strict timestamp and camera parsing; no substring, invalid day or guessed modification time',()=>{
 assert.deepEqual(e.fileInfo('2026-12-30_23-59-59-back.mp4'),{time:'2026-12-30T23:59:59',camera:'rear',cameraLabel:'后方'});
 for(const name of ['copy_2026-12-30_23-59-59-front.mp4','2026-02-30_01-02-03-front.mp4','2026-12-30_24-01-01-front.mp4','2026-12-30_01-02-03-front (1).mp4','random.mp4'])assert.equal(e.fileInfo(name).time,'');
 assert.equal(e.fileInfo('2026-12-30_12-03-59-left_repeater.MP4').camera,'left_repeater');
 assert.equal(e.fileInfo('2026-12-30_12-03-59-right.mp4').camera,'right_repeater');
 assert.equal(e.fileInfo('2026-12-30_12-03-59-wrong.mp4').camera,'unknown');
});
test('explicit time offset validation and date rollover independent of device timezone',()=>{
 const start=e.parseStart('2026-12-31T23:59:59');
 assert.equal(e.timestamp(start,1.5),'2027-01-01 00:00:00');
 assert.equal(e.offsetLabel('+08:00'),'UTC+08:00');
 for(const v of ['+14:15','-12:15','+08:60','GMT',''])assert.equal(e.offsetLabel(v),null);
 assert.equal(e.offsetLabel('-05:30'),'UTC-05:30');
});
test('sort by time and group exact four camera views, not adjacent timestamps',()=>{
 const f=(name)=>({name});
 const rows=e.orderedFiles(['2026-12-30_12-01-00-front.mp4','2026-12-30_12-00-00-right_repeater.mp4','2026-12-30_12-00-00-back.mp4','2026-12-30_11-59-00-front.mp4','2026-12-30_12-00-00-front.mp4','2026-12-30_12-00-00-left_repeater.mp4','random.mp4'].map(f));
 assert.equal(rows[0].time,'2026-12-30T11:59:00');assert.equal(rows.at(-1).time,'');
 const front=rows.find(r=>r.time==='2026-12-30T12:00:00'&&r.camera==='front');
 assert.deepEqual(e.relatedClips(rows,front.file,'same-time').map(r=>r.camera).sort(),['front','left_repeater','rear','right_repeater']);
 assert.deepEqual(e.relatedClips(rows,front.file,'neighbors').map(r=>r.time),['2026-12-30T11:59:00','2026-12-30T12:00:00','2026-12-30T12:01:00']);
});
test('provenance distinguishes filename, calibration, unconfirmed and synthetic demo',()=>{
 const filenameTime='2026-12-30T23:59:59';
 assert.equal(e.provenance({filenameTime,chosenTime:filenameTime,confirmed:false}),'unconfirmed');
 assert.equal(e.provenance({filenameTime,chosenTime:filenameTime,confirmed:true}),'filename-confirmed-by-user');
 assert.equal(e.provenance({filenameTime,chosenTime:'2026-12-31T00:00:01',confirmed:true}),'user-calibrated');
 assert.equal(e.provenance({filenameTime,chosenTime:filenameTime,confirmed:true,demo:true}),'synthetic-demo');
});
test('manifest associates processed copy with source, exact trim offsets, timezone and re-encoding disclosure',()=>{
 const result=e.manifest({file:{name:'2026-12-30_23-59-59-front.mp4',size:100},range:{start:1.2,end:2.5},start:'2026-12-30T23:59:59',offset:'+08:00',confirmed:true,demo:false,stamped:true,settings:{brightness:0},preset:'original',output:{name:'copy.mp4',sizeBytes:200},mode:'兼容实时编码',width:960,height:800,style:'dashcam',corner:'bl',font:'standard',sourceDuration:60});
 assert.equal(result.source.name,'2026-12-30_23-59-59-front.mp4');assert.equal(result.time.clipStartLocal,'2026-12-31 00:00:00.200');assert.equal(result.time.clipEndExclusiveLocal,'2026-12-31 00:00:01.500');
 assert.equal(result.time.timezone,'UTC+08:00');assert.equal(result.processing.boundaries,'approximate');assert.equal(result.processing.reencoded,true);assert.equal(result.processing.audioRemoved,true);assert.equal(result.processing.enhancement.brightness,0);
});
test('latest front is the initial preview, nearby time groups include all views up to the selection cap',()=>{
 const names=['11-59-00','12-00-00','12-01-00','12-02-00'].flatMap(t=>['front','back','left_repeater','right_repeater'].map(c=>'2026-12-30_'+t+'-'+c+'.mp4'));
 const rows=e.orderedFiles(names.map(name=>({name})));
 assert.equal(e.initialClip(rows).file.name,'2026-12-30_12-02-00-front.mp4');
 const anchor=rows.find(r=>r.time==='2026-12-30T12:00:00'&&r.camera==='front');
 const near=e.relatedClips(rows,anchor.file,'near-all');
 assert.equal(near.length,12);assert.equal(near.filter(r=>r.time==='2026-12-30T12:00:00').length,4);
 assert.equal(near.some(r=>r.time==='2026-12-30T12:02:00'),false);
});
