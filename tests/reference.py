#!/usr/bin/env python3
"""Independently reconstruct Open CT endpoints from raw browser CSV rows."""
import argparse
import csv
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path


def rows_from(path):
    with Path(path).open(encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f)
        rows = list(reader)
    assert rows and all(None not in row and None not in row.values() for row in rows)
    return reader.fieldnames, rows


def number(row, key):
    return None if not row[key] else float(row[key])


def divide(numerator, denominator):
    return numerator / denominator if denominator else None


def quantile(values, probability):
    if not values:
        return None
    ordered = sorted(values)
    if len(ordered) == 1:
        return ordered[0]
    return statistics.quantiles(ordered, n=100, method='inclusive')[round(100*probability)-1]


def summary(values):
    if not values:
        return dict.fromkeys(('median','mean','sd','iqr','mad','p10','p90','cv'))
    median = statistics.median(values)
    mean = statistics.fmean(values)
    sd = statistics.stdev(values) if len(values)>1 else None
    return {'median':median,'mean':mean,'sd':sd,'iqr':quantile(values,.75)-quantile(values,.25),
            'mad':statistics.median(abs(x-median) for x in values),'p10':quantile(values,.10),
            'p90':quantile(values,.90),'cv':divide(sd,mean) if sd is not None else None}


def validate(file):
    _, raw = rows_from(file)
    groups = defaultdict(list)
    for row in raw:
        groups[row['record_type']].append(row)
    assert len({r['session_id'] for r in raw}) == 1
    assert len(groups['trial']) == 1
    trial = groups['trial'][0]
    onset = number(trial,'software_onset_perf_ms')
    end = number(trial,'response_close_perf_ms')
    cutoff = number(trial,'deadline_perf_ms')
    elapsed = end-onset if onset is not None and end is not None else None
    config = {r['parameter']:r['value'] for r in groups['config']}
    if trial['reason']=='deadline':
        assert cutoff == end == onset+1000*float(config['duration_s'])
    by_row = {r['row_id']:r for r in groups['row']}
    by_item = {r['item_id']:r for r in groups['item']}
    assert len(by_row)==len(groups['row']) and len(by_item)==len(groups['item'])
    assert len({r['event_id'] for r in groups['input_event']})==len(groups['input_event'])
    items = defaultdict(list)
    for item in groups['item']:
        assert item['row_id'] in by_row
        items[item['row_id']].append(item)
    for identifier, row_items in items.items():
        assert len(row_items)==int(config['items_per_row'])
        assert sorted(int(i['item_index']) for i in row_items)==list(range(1,len(row_items)+1))
        assert sum(i['is_target']=='1' for i in row_items)==int(config['targets_per_row'])
        for i in row_items:
            assert (i['is_target']=='1')==(i['code']=='3-above')

    selections = defaultdict(list)
    selected_ids = set()
    duplicates = Counter()
    attempts = defaultdict(list)
    submits = {}
    inputs = []
    for event in groups['input_event']:
        event_at, handled_at = (number(event,k) for k in ('event_time_perf_ms','handled_perf_ms'))
        row_id, item_id = event['row_id'],event['item_id']
        row = by_row.get(row_id)
        expected = None
        if cutoff is not None and (event_at>=cutoff or handled_at>=cutoff):
            expected = 'late'
        elif row is None or not row['software_onset_perf_ms'] or row_id in submits:
            expected = 'stale_row'
        elif event_at<number(row,'software_onset_perf_ms') or event_at>handled_at:
            expected = 'stale_time'
        elif event['input_kind']=='submit':
            expected = 'submitted'
            submits[row_id] = handled_at
            inputs.append(handled_at)
        elif event['primary']!='1':
            expected = 'non_primary'
        elif event['pointer_type'] not in ('mouse','touch'):
            expected = 'unsupported_pointer'
        elif event['button']!='0':
            expected = 'non_primary'
        elif not item_id:
            expected = 'blank'
            inputs.append(event_at)
        else:
            item = by_item.get(item_id)
            if item is None or item['row_id']!=row_id:
                expected = 'stale_item'
            else:
                x,y = (number(event,k) for k in ('client_x_px','client_y_px'))
                left,top,w,h = (number(item,k) for k in ('stim_x_px','stim_y_px','stim_width_px','stim_height_px'))
                if not (left<=x<left+w and top<=y<top+h):
                    expected = 'outside_item'
                elif item_id in selected_ids:
                    expected = 'duplicate'
                    duplicates[item_id]+=1
                    inputs.append(event_at)
                else:
                    expected = 'correct' if item['is_target']=='1' else 'incorrect'
                    selected_ids.add(item_id)
                    inputs.append(event_at)
                    selections[row_id].append((event_at,expected,int(item['item_index'])))
        assert event['outcome']==expected, (event,expected)
        if expected in ('correct','incorrect','duplicate'):
            attempts[row_id].append((event_at,item_id,expected,float(event['client_x_px']),float(event['client_y_px'])))

    metrics = {(m['scope'],m['scope_id'],m['metric_id']):m for m in groups['metric']}
    assert len(metrics)==len(groups['metric'])
    comparisons=0
    def compare(id_, value, n=None, denominator=None, scope='overall', index=''):
        nonlocal comparisons
        actual=metrics[scope,str(index),id_]
        stored=number(actual,'estimate')
        assert (stored is None and value is None) or (stored is not None and value is not None
               and math.isclose(stored,value,rel_tol=1e-8,abs_tol=1e-8)), (id_,scope,index,stored,value)
        if n is not None:
            assert int(actual['n'])==n, (id_,actual['n'],n)
        if denominator is not None:
            assert math.isclose(float(actual['denominator']),denominator,rel_tol=1e-9,abs_tol=1e-9)
        comparisons+=1

    submitted = [r for r in by_row.values() if r['state']=='submitted']
    assert {r['row_id']:number(r,'response_close_perf_ms') for r in submitted}==submits
    presented = [r for r in by_row.values() if r['software_onset_perf_ms']]
    assert all(r['state'] in ('submitted','timed_out','interrupted') for r in presented)
    terminal = next((r for r in presented if r['state'] in ('interrupted','timed_out')),None)

    total_hits=sum(e[1]=='correct' for events in selections.values() for e in events)
    total_false=len(selected_ids)-total_hits
    tc=sum(len([i for i in items[r['row_id']] if i['is_target']=='1']) for r in submitted)
    dc=sum(len([i for i in items[r['row_id']] if i['is_target']=='0']) for r in submitted)
    hc=sum(e[1]=='correct' for key in submits for e in selections[key])
    fc=sum(e[1]=='incorrect' for key in submits for e in selections[key])
    for id_,value in {'elapsed_ms':elapsed,'presented_rows_n':len(presented),'correct_n':total_hits,'false_n':total_false,
            'duplicate_n':sum(duplicates.values()),'net_score':total_hits-total_false,
            'submitted_net_score':hc-fc if tc else None,'submitted_rows_n':len(submitted),
            'submitted_correct_n':hc,'submitted_false_n':fc,'submitted_targets_n':tc,
            'submitted_distractors_n':dc,'submitted_omission_n':tc-hc if tc else None}.items():
        compare(id_,value)
    for id_,a,b in [('submitted_omission_rate',tc-hc,tc),('submitted_false_rate',fc,dc),('submitted_hit_rate',hc,tc),
                    ('submitted_precision',hc,hc+fc)]:
        compare(id_,divide(a,b),b,b)
    compare('correct_per_min',divide(total_hits*60000,elapsed),total_hits,elapsed)
    new_scoring=groups['metric'][0]['algorithm_version']=='ct-1.1.0'
    if new_scoring:
        metadata={r['parameter']:r['value'] for r in groups['metadata']}
        quality={r['parameter']:r['value'] for r in groups['quality'] if r['parameter']}
        assert metadata['clinical_validation']=='unvalidated' and metadata['doi_status']=='unconfirmed'
        assert metadata['scoring_version']=='ct-1.1.0'
        assert all(r['schema_version']=='ct-1.0.0' and r['app_version']=='1.1.0' for r in raw)
        parts=[trial['protocol_id'],trial['protocol_version'],config['random_algorithm']]
        parts.extend(int(config[k]) for k in ('duration_s','practice_rows','items_per_row','targets_per_row','cell_css_px','gap_css_px','row_top_css_px'))
        hash_value=0xcbf29ce484222325
        for byte in json.dumps(parts,separators=(',',':')).encode():
            hash_value=((hash_value^byte)*0x100000001b3)%2**64
        assert metadata['protocol_fingerprint']==f'{hash_value:016x}'
        assert all(r['parameter']=='metric_nature' and r['value'] in {'primary','secondary','exploratory'} for r in groups['metric'])
        assert metrics['overall','','net_per_min']['value']=='primary'
        assert metrics['overall','','submitted_d_prime']['value']=='exploratory'
        assert quality['technical_status'] in ('no_exposure','needs_review','completed')
        if trial['phase']=='formal' and trial['reason']!='deadline':
            assert quality['comparison_context']=='partial_session'
        compare('net_per_min',divide((total_hits-total_false)*60000,elapsed),total_hits+total_false,elapsed)
        z=statistics.NormalDist().inv_cdf
        if tc and dc:
            a,b=z((hc+.5)/(tc+1)),z((fc+.5)/(dc+1))
            compare('submitted_d_prime',a-b,tc+dc,tc+dc)
            compare('submitted_criterion_c',-(a+b)/2,tc+dc,tc+dc)
            expected='invalid' if hc+fc in (0,tc+dc) else 'caution'
            assert metrics['overall','','submitted_d_prime']['status']==expected
        else:
            compare('submitted_d_prime',None)
            compare('submitted_criterion_c',None)
        counts=Counter(i['code'] for row_id in submits for i in items[row_id])
        false_counts=Counter(i['code'] for row_id in submits for i in items[row_id] if i['item_id'] in selected_ids)
        for code in ('3-below','8-above','8-below'):
            compare('distractor_presented_n',counts[code],scope='distractor',index=code)
            compare('distractor_false_n',false_counts[code],scope='distractor',index=code)
            compare('distractor_false_rate',divide(false_counts[code],counts[code]),counts[code],counts[code],'distractor',code)

    compare('submitted_items_per_min',divide((tc+dc)*60000,elapsed),tc+dc,elapsed)
    ts=selections[terminal['row_id']] if terminal else []
    th=sum(e[1]=='correct' for e in ts)
    compare('terminal_correct_n',th if terminal else None)
    compare('terminal_false_n',len(ts)-th if terminal else None)
    compare('terminal_unselected_targets_n',int(config['targets_per_row'])-th if terminal else None)

    first,completion,intervals_by_row = [],[],[]
    backwards = 0
    for row in presented:
        key=row['row_id']
        ordered=sorted(selections[key],key=lambda x:x[0])
        times=[t for t,kind,_ in ordered if kind=='correct']
        intervals_by_row.append([b-a for a,b in zip(times,times[1:])])
        backwards+=sum(current[2]<previous[2] for previous,current in zip(ordered,ordered[1:]))
        if ordered:
            first.append(ordered[0][0]-number(row,'software_onset_perf_ms'))
        if key in submits:
            completion.append(submits[key]-number(row,'software_onset_perf_ms'))
    for prefix,data in [('first_latency',first),('row_completion',completion),
                        ('correct_interval',[x for xs in intervals_by_row for x in xs])]:
        for stat,value in summary(data).items():
            compare(prefix+'_'+stat+('' if stat=='cv' else '_ms'),value,len(data))
    pairs=[(a,b) for row in intervals_by_row for a,b in zip(row,row[1:])]
    rmssd=math.sqrt(statistics.fmean((a-b)**2 for a,b in pairs)) if pairs else None
    lag=None
    if len(pairs)>1:
        x,y=zip(*pairs)
        if len(set(x))>1 and len(set(y))>1:
            lag=statistics.correlation(x,y)
    compare('correct_interval_rmssd_ms',rmssd,len(pairs))
    compare('correct_interval_lag1',lag,len(pairs))
    compare('backward_jump_n',backwards)
    if new_scoring:
        distances,speeds=[],[]
        by_gap=defaultdict(list)
        revisits=Counter()
        for row in presented:
            ordered=sorted(attempts[row['row_id']],key=lambda event:event[0])
            first_marks=[v for v in ordered if v[2]!='duplicate']
            for a,b in zip(first_marks,first_marks[1:]):
                distance=math.dist(a[3:],b[3:])
                distances.append(distance)
                if b[0]>a[0]:
                    speeds.append(distance/(b[0]-a[0])*1000)
            hits=[v for v in first_marks if v[2]=='correct']
            for a,b in zip(hits,hits[1:]):
                gap=abs(int(by_item[a[1]]['item_index'])-int(by_item[b[1]]['item_index']))
                by_gap[min(3,gap)].append(b[0]-a[0])
            previously=set()
            last_item=None
            for _,item,outcome,*_ in ordered:
                if outcome=='duplicate':
                    key='unresolved' if item not in previously else 'immediate' if item==last_item else 'delayed'
                    revisits[key]+=1
                else:
                    previously.add(item)
                last_item=item
        compare('backward_jump_rate',divide(backwards,len(distances)),len(distances),len(distances))
        compare('mark_distance_median_px',summary(distances)['median'],len(distances))
        compare('mark_speed_median_px_s',summary(speeds)['median'],len(speeds))
        attempt_n=len(selected_ids)+sum(duplicates.values())
        for kind in ('immediate','delayed','unresolved'):
            compare(kind+'_revisit_n',revisits[kind],attempt_n)
            if kind!='unresolved':
                compare(kind+'_revisit_rate',divide(revisits[kind],attempt_n),attempt_n,attempt_n)
        for index,key in [(1,'1'),(2,'2'),(3,'3+')]:
            for id_,stat in [('correct_interval_median_ms','median'),('correct_interval_cv','cv')]:
                compare(id_,summary(by_gap[index])[stat],len(by_gap[index]),scope='distance_band',index=key)
    if elapsed is None:
        compare('longest_no_input_ms',None)
    else:
        boundaries=[onset,*sorted(inputs),end]
        compare('longest_no_input_ms',max(b-a for a,b in zip(boundaries,boundaries[1:])))
    for pos in range(1,int(config['items_per_row'])+1):
        eligible=[i for r in submitted for i in items[r['row_id']] if int(i['item_index'])==pos and i['is_target']=='1']
        compare('target_position_n',len(eligible),scope='position',index=pos)
        compare('target_position_hit_rate',divide(sum(i['item_id'] in selected_ids for i in eligible),len(eligible)),
                len(eligible),len(eligible),'position',pos)
        compare('position_duplicate_n',sum(n for item_id,n in duplicates.items() if int(by_item[item_id]['item_index'])==pos),
                scope='position',index=pos)
    if elapsed and elapsed>0:
        spans=[(0,elapsed/2,'half',1),(elapsed/2,elapsed,'half',2)]
        spans.extend((30000*i,min(elapsed,30000*(i+1)),'window_30s',i+1) for i in range(math.ceil(elapsed/30000)))
        net_windows=[]
        for a,b,scope,index in spans:
            def inside(time):
                return onset+a<=time and (time<onset+b or (b==elapsed and time==end))
            hits=sum(inside(t) and kind=='correct' for es in selections.values() for t,kind,_ in es)
            false=sum(inside(t) and kind=='incorrect' for es in selections.values() for t,kind,_ in es)
            exposure=sum(max(0,min(onset+b,float(r['response_close_perf_ms']))-
                         max(onset+a,float(r['software_onset_perf_ms']))) for r in presented)
            assigned=[r for r in submitted if inside(submits[r['row_id']])]
            targets=sum(i['is_target']=='1' for r in assigned for i in items[r['row_id']])
            other=sum(i['is_target']=='0' for r in assigned for i in items[r['row_id']])
            h=sum(e[1]=='correct' for r in assigned for e in selections[r['row_id']])
            f=sum(e[1]=='incorrect' for r in assigned for e in selections[r['row_id']])
            if new_scoring:
                net=(hits-false)*60000/(b-a)
                compare('net_per_min',net,hits+false,b-a,scope,index)
                if scope=='window_30s' and b-a==30000:
                    net_windows.append(net)
            for id_,value in {'correct_n':hits,'false_n':false,'exposure_ms':exposure,'submitted_rows_n':len(assigned),
                    'crossing_submitted_rows_n':sum(float(r['software_onset_perf_ms'])<onset+a for r in assigned),
                    'submitted_items_per_min':(targets+other)*60000/(b-a),'correct_per_min':hits*60000/(b-a),
                    'submitted_omission_rate':divide(targets-h,targets),'submitted_false_rate':divide(f,other)}.items():
                compare(id_,value,scope=scope,index=index)
        if new_scoring:
            fit=statistics.linear_regression([i/2 for i in range(len(net_windows))],net_windows).slope if len(net_windows)>1 else None
            compare('net_rate_time_slope',fit,len(net_windows))
    print(f'{Path(file).name}: PASS {comparisons} independent metric comparisons across {len(by_row)} rows and {len(groups["input_event"])} inputs')


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('files', nargs='+')
    parser.add_argument('--mark-simulation',metavar='OUTPUT')
    args=parser.parse_args()
    if args.mark_simulation:
        assert len(args.files)==1
        header,raw=rows_from(args.files[0])
        assert raw[0]['participant_id'].startswith('SIMULATED'), 'Expected controlled simulation'
        mark=next(r for r in raw if r['record_type']=='metadata' and r['parameter']=='data_origin')
        mark['value']='SIMULATED'
        with Path(args.mark_simulation).open('w',encoding='utf-8-sig',newline='') as f:
            w=csv.DictWriter(f,header);w.writeheader();w.writerows(raw)
        validate(args.mark_simulation)
    else:
        for file in args.files:
            validate(file)

if __name__=='__main__':
    main()
