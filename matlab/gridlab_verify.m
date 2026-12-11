%% GridLab 3D - MATLAB verification of the solver's numbers and simulations
%
% Rebuilds every preset independently in MATLAB from its block diagram (Control System Toolbox: tf, connect,
% feedback, margin, lsim) and compares three columns:
%   course  - the value stated in the course examples (where one is stated)
%   solver  - the GridLab 3D Python solver (exported by scripts/export_matlab_reference.py)
%   MATLAB  - this script
% The solver uses a state-space model stepped with an exact zero-order hold; this script uses transfer-function
% block algebra, so the two are built differently and only meet in the results.
%
% Checked for each preset: preset data, closed-loop poles, steady state (frequency, generation changes, tie flow),
% frequency nadir and its time, and the whole time response (frequency, mechanical power, tie flow, ACE, terminal
% voltage) sample by sample. Example A also checks the closed-loop transfer function and the critical gain
% K_crit = 1/R_crit from the jw-axis crossing. The AVR preset checks the voltage loop.
%
% Usage (MATLAB R2016b or later with the Control System Toolbox), from the project folder:
%   backend\.venv\Scripts\python.exe scripts\export_matlab_reference.py   (refreshes gridlab_reference.json)
%   matlab -batch "run('matlab/gridlab_verify.m')"        or open this file in MATLAB and press Run
% Outputs in matlab/results: comparison.csv, verification_log.txt and one figure per preset.

clear; clc;
here = fileparts(mfilename('fullpath'));
outdir = fullfile(here, 'results');
if ~exist(outdir, 'dir'), mkdir(outdir); end
logfile = fullfile(outdir, 'verification_log.txt');
if exist(logfile, 'file'), delete(logfile); end
diary(logfile);
assert(license('test', 'Control_Toolbox') == 1, 'This script needs the Control System Toolbox.');

ref = jsondecode(fileread(fullfile(here, 'gridlab_reference.json')));
fprintf('GridLab 3D - MATLAB verification (%s, %s)\n', version, char(datetime('now', 'Format', 'yyyy-MM-dd HH:mm')));
fprintf('Reference: %s, time step %.3g s\n\n', ref.generated_by, ref.dt_s);

% ---------------------------------------------------------------------------------------------------------------
% Preset data, entered by hand from the course examples (checked against the exported presets below)
% ---------------------------------------------------------------------------------------------------------------
P = struct();
unitA = struct('S', 250, 'R', 0.05, 'H', 5, 'Tg', 0.2, 'Tt', 0.5, 'area', 1);
P.A = struct('f0', 60, 'SB', 250, 'D', 0.8, 'units', unitA, 'Ps', [], 'Ki', 0, 'dPL', 50, 'dVref', 0);
P.B = struct('f0', 60, 'SB', 1000, 'D', 0.0, ...
    'units', [struct('S', 600, 'R', 0.06, 'H', 5, 'Tg', 0.2, 'Tt', 0.5, 'area', 1), ...
              struct('S', 500, 'R', 0.04, 'H', 5, 'Tg', 0.2, 'Tt', 0.5, 'area', 1)], ...
    'Ps', [], 'Ki', 0, 'dPL', 90, 'dVref', 0);
P.B_D1_5 = P.B;  P.B_D1_5.D = 1.5;
P.C = struct('f0', 60, 'SB', 1000, 'D', [0.6 0.9], ...
    'units', [struct('S', 1000, 'R', 0.05,   'H', 5, 'Tg', 0.2, 'Tt', 0.5, 'area', 1), ...
              struct('S', 1000, 'R', 0.0625, 'H', 4, 'Tg', 0.3, 'Tt', 0.6, 'area', 2)], ...
    'Ps', 2.0, 'Ki', [0 0], 'dPL', [187.5 0], 'dVref', 0);
P.C_AGC = P.C;   P.C_AGC.Ki = [0.3 0.3];          % tie-line bias AGC, B_i = beta_i (illustrative gain)
P.A_AGC = P.A;   P.A_AGC.Ki = 7;                  % single-area AGC, ACE = delta omega (illustrative gain)
P.S_AVR = P.A;   P.S_AVR.dPL = 0;  P.S_AVR.dVref = 0.05;
AVR = struct('Ka', 10, 'Ta', 0.1, 'Ke', 1, 'Te', 0.4, 'Kg', 1, 'Tv', 1, 'Ks', 1, 'Ts', 0.01);  % provisional textbook values

% Values stated in the course examples (NaN = not stated)
course = struct();
course.A = struct('f1', 59.42307692, 'dPm1', NaN, 'K_crit', 73.9648, 'w_cross', 3.25, ...
                  'poles', [-5.8863, -0.5968 + 1.7825i, -0.5968 - 1.7825i], ...
                  'num', [0.1 0.7 1], 'den', [1 7.08 10.56 20.8]);
course.B = struct('f1', 59.76, 'dPm1', 40, 'dPm2', 50);
course.B_D1_5 = struct('f1', 59.775, 'dPm1', 37.5, 'dPm2', 46.875);
course.C = struct('f1', 59.7, 'f2', 59.7, 'dPm1', 100, 'dPm2', 80, 'p12', -84.5);

cases = {'A', 'B', 'B-D1.5', 'C', 'C-AGC', 'A-AGC', 'S-AVR'};
rows = cell(0, 6);   % {case, quantity, course, solver, MATLAB, tolerance}

for c = 1:numel(cases)
    id = cases{c};  key = matlab.lang.makeValidName(id);
    R = ref.cases.(key);  p = P.(key);
    fprintf('=== %s: %s ===\n', id, R.title);
    check_data(p, R.scenario, AVR);
    t = R.t_s(:);
    S = R.series;
    nA = numel(p.D);  nU = numel(p.units);

    if p.dVref ~= 0
        % ---------------- AVR loop: amplifier, exciter, generator field, sensor ----------------
        G = tf(AVR.Ka, [AVR.Ta 1]) * tf(AVR.Ke, [AVR.Te 1]) * tf(AVR.Kg, [AVR.Tv 1]);
        H = tf(AVR.Ks, [AVR.Ts 1]);
        T = feedback(G, H);
        vt = 1 + lsim(T, p.dVref * ones(size(t)), t);
        vt_ss = dcgain(T) * p.dVref;
        rows(end+1, :) = {id, 'AVR steady-state dVt (pu)', NaN, R.steady.avr_vt_pu.g1, vt_ss, 1e-9};
        rows(end+1, :) = {id, 'AVR closed-loop poles, max distance', NaN, 0, pole_distance(pole(T), R.avr_poles.g1), 1e-6};
        rows(end+1, :) = {id, 'Vt(t) max |difference| (pu)', NaN, 0, max(abs(vt - S.Vt_pu_g1)), 1e-6};
        plot_case(outdir, id, R.title, t, {'Terminal voltage V_t (pu)'}, {vt}, {S.Vt_pu_g1}, {'V_t'});
        continue
    end

    % ---------------- LFC (+ AGC, tie line) from block diagrams ----------------
    sys = lfc_model(p);
    u = repmat(p.dPL / p.SB, numel(t), 1);              % load step(s) at t = 0, pu on S_B
    y = lsim(sys, u, t);
    yss = dcgain(sys) * (p.dPL(:) / p.SB);
    % output order: w_1..w_nA, Pm_1..Pm_nU, [p12], [ace_1..ace_nA]
    f   = p.f0 * (1 + y(:, 1:nA));
    Pm  = p.SB * y(:, nA + (1:nU));
    k = nA + nU;

    % preset data -> characteristic numbers
    poles_m = pole(sys);
    rows(end+1, :) = {id, 'Closed-loop poles, max distance', NaN, 0, pole_distance(poles_m, R.poles), 1e-6};
    rows(end+1, :) = {id, 'Number of closed-loop poles', NaN, size(R.poles, 1), numel(poles_m), 0};
    cs = get_course(course, key);
    for a = 1:nA
        fa = sprintf('a%d', a);
        rows(end+1, :) = {id, sprintf('Steady-state f, area %d (Hz)', a), cs.(sprintf('f%d', a)), ...
            R.steady.areas.(fa).f_hz, p.f0 * (1 + yss(a)), 1e-6};
        rows(end+1, :) = {id, sprintf('f(t) area %d, max |difference| (Hz)', a), NaN, 0, ...
            max(abs(f(:, a) - S.(sprintf('f_hz_a%d', a)))), 1e-6};
        % the solver reports the nadir from its preview run: horizon T chosen from the poles, step 0.02 s
        % (0.05 s above 60 s, 0.1 s above 150 s). Same grid here, then a 1 ms grid for the true nadir.
        mt = R.metrics;  Th = mt.horizon_s;
        dth = 0.02;  if Th > 60, dth = 0.05; end;  if Th > 150, dth = 0.1; end
        tg = (0:round(Th / dth))' * dth;
        yg = lsim(sys, repmat(p.dPL / p.SB, numel(tg), 1), tg);
        [gmin, jg] = min(p.f0 * (1 + yg(:, a)));
        tf1 = (0:round(Th / 1e-3))' * 1e-3;
        y1 = lsim(sys, repmat(p.dPL / p.SB, numel(tf1), 1), tf1);
        [fmin1, j1] = min(p.f0 * (1 + y1(:, a)));
        rows(end+1, :) = {id, sprintf('Nadir, area %d (Hz), solver grid', a), NaN, mt.(sprintf('a%d_nadir_hz', a)), gmin, 1e-9};
        rows(end+1, :) = {id, sprintf('Time of nadir, area %d (s), solver grid', a), NaN, mt.(sprintf('a%d_t_nadir_s', a)), tg(jg), 1e-9};
        rows(end+1, :) = {id, sprintf('Nadir, area %d (Hz), 1 ms grid', a), NaN, mt.(sprintf('a%d_nadir_hz', a)), fmin1, 1e-3};
        rows(end+1, :) = {id, sprintf('Time of nadir, area %d (s), 1 ms grid', a), NaN, mt.(sprintf('a%d_t_nadir_s', a)), tf1(j1), dth};
    end
    for i = 1:nU
        gi = sprintf('g%d', i);
        rows(end+1, :) = {id, sprintf('Steady-state dPm, unit %d (MW)', i), cs.(sprintf('dPm%d', i)), ...
            R.steady.units.(gi).dP_mw, p.SB * yss(nA + i), 1e-6};
        rows(end+1, :) = {id, sprintf('dPm(t) unit %d, max |difference| (MW)', i), NaN, 0, ...
            max(abs(Pm(:, i) - S.(sprintf('dPm_mw_g%d', i)))), 1e-6};
    end
    titles = {'Frequency (Hz)', 'Mechanical power change \DeltaP_m (MW)'};
    mat = {f, Pm};  sol = {series_mat(S, 'f_hz_a', nA), series_mat(S, 'dPm_mw_g', nU)};
    legends = {arrayfun(@(a) sprintf('f_%d', a), 1:nA, 'UniformOutput', false), ...
               arrayfun(@(i) sprintf('\\DeltaP_{m%d}', i), 1:nU, 'UniformOutput', false)};
    if nA == 2
        k = k + 1;
        p12 = p.SB * y(:, k);
        rows(end+1, :) = {id, 'Steady-state tie flow P12 (MW)', cs.p12, R.steady.p12_mw, p.SB * yss(k), 1e-6};
        rows(end+1, :) = {id, 'P12(t), max |difference| (MW)', NaN, 0, max(abs(p12 - S.p12_mw)), 1e-6};
        titles{end+1} = 'Tie-line flow \DeltaP_{12} (MW)';  mat{end+1} = p12;  sol{end+1} = S.p12_mw;  legends{end+1} = {'\DeltaP_{12}'};
    end
    if any(p.Ki > 0)
        ace = y(:, k + (1:nA));
        for a = 1:nA
            rows(end+1, :) = {id, sprintf('ACE(t) area %d, max |difference| (pu)', a), NaN, 0, ...
                max(abs(ace(:, a) - S.(sprintf('ace_pu_a%d', a)))), 1e-6};
        end
        titles{end+1} = 'Area control error (pu)';  mat{end+1} = ace;  sol{end+1} = series_mat(S, 'ace_pu_a', nA);
        legends{end+1} = arrayfun(@(a) sprintf('ACE_%d', a), 1:nA, 'UniformOutput', false);
    end

    if strcmp(id, 'A')
        % closed-loop transfer function dOmega/(-dPL) and the stability limit in K = 1/R
        T = minreal(-tf(sys(1, 1)), 1e-9);
        [num, den] = tfdata(T, 'v');
        num = num / den(1);  den = den / den(1);
        num = num(find(abs(num) > 1e-12, 1):end);
        for j = 1:numel(course.A.den)
            rows(end+1, :) = {id, sprintf('CLTF denominator coefficient s^%d', numel(course.A.den) - j), ...
                course.A.den(j), NaN, den(j), 1e-9};
        end
        for j = 1:numel(course.A.num)
            rows(end+1, :) = {id, sprintf('CLTF numerator coefficient s^%d', numel(course.A.num) - j), ...
                course.A.num(j), NaN, num(j), 1e-9};
        end
        u1 = p.units(1);
        L = tf(1, [u1.Tg 1]) * tf(1, [u1.Tt 1]) * tf(1, [2 * u1.H * u1.S / p.SB, p.D]);   % loop without K = 1/R
        % Stability limit: 1 + K L(jw) = 0 with L = 1/d(s). Im d(jw) = 0 gives the crossing frequency, and
        % K = -Re d(jw). Solved with polynomial roots, which is exact (margin/allmargin are numerical and gave
        % 73.97 here; see the log line below).
        [~, d] = tfdata(L, 'v');  d = d(find(d, 1):end);
        n = numel(d) - 1;  kpow = n:-1:0;
        im = d .* imag(1i .^ kpow);  re = d .* real(1i .^ kpow);       % coefficients of w^k in Im and Re of d(jw)
        wr = roots(im);  wr = real(wr(abs(imag(wr)) < 1e-9 & real(wr) > 1e-9));
        Kc = -polyval(re, wr);  ok = Kc > 0;
        [Gm, kk] = min(Kc(ok));  wr = wr(ok);  Wcg = wr(kk);
        gm = allmargin(L);
        fprintf('  K_crit: exact from Im d(jw) = 0: %.6f at %.6f rad/s; allmargin (numerical): %.6f\n', Gm, Wcg, min(gm.GainMargin));
        rows(end+1, :) = {id, 'Critical gain K_crit (jw-axis crossing)', course.A.K_crit, R.K_crit, Gm, 1e-4};
        rows(end+1, :) = {id, 'R_crit = 1/K_crit (pu)', 1 / course.A.K_crit, 1 / R.K_crit, 1 / Gm, 1e-7};
        rows(end+1, :) = {id, 'jw-axis crossing at K_crit (rad/s)', course.A.w_cross, R.omega_cross, Wcg, 0.01};
        cp = sort_poles(course.A.poles(:));  mp = sort_poles(poles_m);  sp = sort_poles(R.poles(:, 1) + 1i * R.poles(:, 2));
        for j = 1:3
            rows(end+1, :) = {id, sprintf('Pole %d real part (R = 0.05 pu)', j), real(cp(j)), real(sp(j)), real(mp(j)), 1e-4};
            if imag(cp(j)) ~= 0
                rows(end+1, :) = {id, sprintf('Pole %d imaginary part (R = 0.05 pu)', j), imag(cp(j)), imag(sp(j)), imag(mp(j)), 1e-4};
            end
        end
    end
    plot_case(outdir, id, R.title, t, titles, mat, sol, legends);
end

% ---------------------------------------------------------------------------------------------------------------
% Report
% ---------------------------------------------------------------------------------------------------------------
Tbl = cell2table(rows, 'VariableNames', {'Case', 'Quantity', 'Course', 'Solver', 'MATLAB', 'Tolerance'});
Tbl.Difference = abs(Tbl.Solver - Tbl.MATLAB);
isDiffRow = contains(Tbl.Quantity, 'difference') | contains(Tbl.Quantity, 'distance');
Tbl.Difference(isDiffRow) = Tbl.MATLAB(isDiffRow);          % these rows already hold a difference
Tbl.Pass = Tbl.Difference <= Tbl.Tolerance | isnan(Tbl.Solver);   % no solver value: the course check decides
hasCourse = ~isnan(Tbl.Course);
Tbl.CoursePass = true(height(Tbl), 1);
Tbl.CoursePass(hasCourse) = abs(Tbl.MATLAB(hasCourse) - Tbl.Course(hasCourse)) <= max(Tbl.Tolerance(hasCourse), 1e-4);   % course values are printed to 4-5 digits
writetable(Tbl, fullfile(outdir, 'comparison.csv'));

fprintf('\n%-7s %-44s %14s %16s %16s %10s %s\n', 'Case', 'Quantity', 'Course', 'Solver', 'MATLAB', '|diff|', 'OK');
for r = 1:height(Tbl)
    fprintf('%-7s %-44s %14s %16s %16.10g %10s %s\n', Tbl.Case{r}, Tbl.Quantity{r}, num_or_dash(Tbl.Course(r)), ...
        num_or_dash(Tbl.Solver(r)), Tbl.MATLAB(r), num_or_dash(Tbl.Difference(r), '%.2e'), pass_text(Tbl.Pass(r) && Tbl.CoursePass(r)));
end
nFail = sum(~(Tbl.Pass & Tbl.CoursePass));
fprintf('\n%d comparisons, %d against a course value; largest time-response difference %.2e.\n', ...
    height(Tbl), sum(hasCourse), max(Tbl.Difference(contains(Tbl.Quantity, '(t)'))));
if nFail == 0
    fprintf('RESULT: all %d comparisons agree within tolerance.\n', height(Tbl));
else
    fprintf('RESULT: %d of %d comparisons FAILED.\n', nFail, height(Tbl));
end
fprintf('Results: matlab/results (comparison.csv, verification_log.txt, fig_*.png)\n');
diary off;
if nFail > 0, error('GridLab:verify', '%d comparisons failed', nFail); end

% ===============================================================================================================
% Local functions
% ===============================================================================================================
function sys = lfc_model(p)
% LFC of 1-2 areas with 1+ units each, built from the block diagram:
%   governor 1/(1+Tg s), turbine 1/(1+Tt s), rotor and load 1/(2H s + D), droop feedback 1/R (common base),
%   tie line Ps/s on (w1 - w2), AGC integral -Ki/s on the ACE (ACE = dw for one area, P12 + B w for two areas).
    nA = numel(p.D);  nU = numel(p.units);
    blocks = {};
    for a = 1:nA
        in = [p.units.area] == a;
        Ha = sum([p.units(in).H] .* [p.units(in).S]) / p.SB;       % equivalent inertia on S_B
        blocks{end+1} = named(tf(1, [2 * Ha, p.D(a)]), sprintf('acc%d', a), sprintf('w%d', a));
    end
    beta = p.D;
    for i = 1:nU
        u = p.units(i);
        RB = u.R * p.SB / u.S;                                       % droop on the common base
        beta(u.area) = beta(u.area) + 1 / RB;
        blocks{end+1} = named(tf(1, [u.Tg 1]), sprintf('u%d', i), sprintf('pv%d', i));
        blocks{end+1} = named(tf(1, [u.Tt 1]), sprintf('pv%d', i), sprintf('pm%d', i));
        blocks{end+1} = named(tf(1 / RB), sprintf('w%d', u.area), sprintf('dr%d', i));
        if p.Ki(u.area) > 0
            inA = [p.units.area] == u.area;
            alpha = u.S / sum([p.units(inA).S]);                    % participation in proportion to rating
            blocks{end+1} = named(tf(alpha), sprintf('z%d', u.area), sprintf('zi%d', i));
            blocks{end+1} = sumblk(sprintf('u%d = zi%d - dr%d', i, i, i));
        else
            blocks{end+1} = sumblk(sprintf('u%d = -dr%d', i, i));
        end
    end
    for a = 1:nA
        terms = sprintf(' + pm%d', find([p.units.area] == a));
        expr = sprintf('acc%d = %s - PL%d', a, terms(4:end), a);
        if nA == 2, expr = [expr, sprintf(' %s p12', char('-' * (a == 1) + '+' * (a == 2)))]; end
        blocks{end+1} = sumblk(expr);
    end
    outputs = [arrayfun(@(a) sprintf('w%d', a), 1:nA, 'UniformOutput', false), ...
               arrayfun(@(i) sprintf('pm%d', i), 1:nU, 'UniformOutput', false)];
    if nA == 2
        blocks{end+1} = sumblk('d12 = w1 - w2');
        blocks{end+1} = named(tf(p.Ps, [1 0]), 'd12', 'p12');       % Ps/s on per-unit speed, as drawn
        outputs{end+1} = 'p12';
    end
    if any(p.Ki > 0)
        for a = 1:nA
            if nA == 2
                blocks{end+1} = named(tf(beta(a)), sprintf('w%d', a), sprintf('bw%d', a));    % B_i = beta_i
                blocks{end+1} = sumblk(sprintf('ace%d = bw%d %s p12', a, a, char('+' * (a == 1) + '-' * (a == 2))));
            else
                blocks{end+1} = named(tf(1), 'w1', 'ace1');
            end
            blocks{end+1} = named(tf(-p.Ki(a), [1 0]), sprintf('ace%d', a), sprintf('z%d', a));
            outputs{end+1} = sprintf('ace%d', a);
        end
    end
    inputs = arrayfun(@(a) sprintf('PL%d', a), 1:nA, 'UniformOutput', false);
    sys = connect(blocks{:}, inputs, outputs);
end

function b = named(b, in, out)
    b.InputName = in;  b.OutputName = out;
end

function check_data(p, sc, AVR)
% stop if the hand-entered data differ from the exported preset
    assert(abs(p.SB - sc.base_mva) < 1e-12 && abs(p.f0 - sc.f0_hz) < 1e-12, 'base or f0 differs');
    areas = sc.areas;  units = sc.units;
    for a = 1:numel(p.D)
        assert(abs(p.D(a) - areas(a).D_pu) < 1e-12, 'D differs in area %d', a);
        ki = 0;  if areas(a).agc_enabled, ki = areas(a).Ki; end
        assert(abs(p.Ki(a) - ki) < 1e-12, 'Ki differs in area %d', a);
    end
    for i = 1:numel(p.units)
        u = p.units(i);  s = units(i);
        assert(all(abs([u.S u.R u.H u.Tg u.Tt] - [s.rating_mva s.R_pu_own s.H_s s.Tg_s s.Tt_s]) < 1e-12), 'unit %d differs', i);
        v = s.avr;
        assert(all(abs([AVR.Ka AVR.Ta AVR.Ke AVR.Te AVR.Kg AVR.Tv AVR.Ks AVR.Ts] - [v.Ka v.Ta v.Ke v.Te v.Kg v.Tv v.Ks v.Ts]) < 1e-12), 'AVR data differ');
    end
    ev = sc.events;  if isstruct(ev), ev = num2cell(ev); end
    dPL = zeros(1, numel(p.D));  dV = 0;
    for e = 1:numel(ev)
        x = ev{e};
        if strcmp(x.kind, 'load_step'), dPL(str2double(x.area_id(2:end))) = dPL(str2double(x.area_id(2:end))) + x.dP_mw; end
        if strcmp(x.kind, 'vref_step'), dV = dV + x.dV_pu; end
    end
    assert(all(abs(dPL - p.dPL) < 1e-9) && abs(dV - p.dVref) < 1e-12, 'disturbance differs');
    if numel(p.D) == 2, assert(abs(p.Ps - sc.tie_lines.Ps_pu) < 1e-12, 'Ps differs'); end
    fprintf('  preset data match the exported scenario\n');
end

function cs = get_course(course, key)
    fields = {'f1', 'f2', 'dPm1', 'dPm2', 'p12'};
    cs = cell2struct(num2cell(nan(1, numel(fields))), fields, 2);
    if isfield(course, key)
        src = course.(key);
        for f = fields
            if isfield(src, f{1}), cs.(f{1}) = src.(f{1}); end
        end
    end
end

function d = pole_distance(pm, ref)
% largest distance from each solver pole to the nearest MATLAB pole (and back)
    pr = ref(:, 1) + 1i * ref(:, 2);
    d = max([arrayfun(@(z) min(abs(pm - z)), pr); arrayfun(@(z) min(abs(pr - z)), pm)]);
end

function z = sort_poles(z)
    [~, k] = sortrows([real(z), -imag(z)], [1 2]);
    z = z(k);
end

function M = series_mat(S, prefix, n)
    M = cell2mat(arrayfun(@(k) S.(sprintf('%s%d', prefix, k)), 1:n, 'UniformOutput', false));
end

function plot_case(outdir, id, ttl, t, titles, mat, sol, legends)
    fig = figure('Visible', 'off', 'Color', 'w', 'Position', [100 100 1100 330 * ceil(numel(titles) / 2)]);
    try, theme(fig, 'light'); catch, end                 % R2025a+ may default to the dark theme
    tl = tiledlayout(fig, ceil(numel(titles) / 2), min(2, numel(titles)), 'TileSpacing', 'compact', 'Padding', 'compact');
    title(tl, sprintf('%s: %s  -  MATLAB (lines) vs GridLab 3D solver (markers)', id, ttl), 'Interpreter', 'none');
    every = max(1, round(numel(t) / 40));
    for k = 1:numel(titles)
        ax = nexttile(tl);  hold(ax, 'on');  grid(ax, 'on');
        m = mat{k};  s = sol{k};  co = lines(size(m, 2));
        h = gobjects(0);
        for j = 1:size(m, 2)
            h(end+1) = plot(ax, t, m(:, j), '-', 'Color', co(j, :), 'LineWidth', 1.4); %#ok<AGROW>
            plot(ax, t(1:every:end), s(1:every:end, j), 'o', 'Color', co(j, :), 'MarkerSize', 4);
        end
        title(ax, titles{k});  xlabel(ax, 't (s)');
        legend(ax, h, legends{k}, 'Location', 'best');
    end
    exportgraphics(fig, fullfile(outdir, sprintf('fig_%s.png', matlab.lang.makeValidName(id))), 'Resolution', 150);
    close(fig);
end

function s = num_or_dash(x, fmt)
    if nargin < 2, fmt = '%.10g'; end
    if isnan(x), s = '-'; else, s = sprintf(fmt, x); end
end

function s = pass_text(ok)
    if ok, s = 'yes'; else, s = 'FAIL'; end
end
