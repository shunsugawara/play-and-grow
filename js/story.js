(function () {
  window.PlayGrow = window.PlayGrow || {};

  const CHAPTERS = [
    {
      id: "math",
      chapterNum: 1,
      chapterLabel: "だい1しょう",
      title: "かずの フルーツばたけ",
      shortTitle: "かずの くに",
      icon: "🍎",
      shardName: "あかい ほし",
      shardEmoji: "❤️",
      themeClass: "node-math",
      speakerEmoji: "🌟",
      speakerName: "ぽぽ",
      introText: "たいへん！ いたずらぐもが フルーツを ちらかしちゃった！ みんなで かずを あてて、あかい ほしを とりもどそう！",
      clearText: "やったね！ フルーツばたけが げんきに なって、「あかい ほし」が もどってきたよ！",
      desc: {
        easy: "ふうせんを ぽんっ！ いくつ あるか かぞえよう！",
        normal: "ふうせんを わって、10をつくろう・たしひき バトル！"
      }
    },
    {
      id: "word",
      chapterNum: 2,
      chapterLabel: "だい2しょう",
      title: "ことばの まほうのもり",
      shortTitle: "ことばの もり",
      icon: "🔤",
      shardName: "みどりの ほし",
      shardEmoji: "💚",
      themeClass: "node-word",
      speakerEmoji: "🌟",
      speakerName: "ぽぽ",
      introText: "もりの ことばが バラバラに なっちゃった！ まほうの ひらがなを ならべて、みどりの ほしを とりもどそう！",
      clearText: "すごい まほうだね！ もりに ことばが もどって、「みどりの ほし」が かがやいたよ！",
      desc: {
        easy: "もじを とばして かんたんな ことばを つくろう！",
        normal: "ちょっぴり むずかしい ことばを まほうで 完成させよう！"
      }
    },
    {
      id: "memory",
      chapterNum: 3,
      chapterLabel: "だい3しょう",
      title: "きおくの イルカうみ",
      shortTitle: "きおくの うみ",
      icon: "🐬",
      shardName: "あおい ほし",
      shardEmoji: "💙",
      themeClass: "node-memory",
      speakerEmoji: "🌟",
      speakerName: "ぽぽ",
      introText: "うみの なかまたちと おんがく リレーだよ！ ひかった じゅんばんに タップして、あおい ほしを めざめさせよう！",
      clearText: "すてきな イルカショーだったね！ うみの そこから「あおい ほし」が とびだしたよ！",
      desc: {
        easy: "4つの どうぶつ、ひかった じゅんばんに ジャンプ！",
        normal: "6つの どうぶつ！ ながい じゅんばんに チャレンジ！"
      }
    },
    {
      id: "action",
      chapterNum: 4,
      chapterLabel: "だい4しょう",
      title: "とびだせ！ ほしキャッチ",
      shortTitle: "ほしキャッチ",
      icon: "⚡",
      shardName: "きいろの ほし",
      shardEmoji: "💛",
      themeClass: "node-action",
      speakerEmoji: "🌟",
      speakerName: "ぽぽ",
      introText: "ほしぞらの どうくつに きたよ！ とびだす おたからを すばやく タップしよう！ いたずらぐもには さわっちゃ ダメだよ！",
      clearText: "めにも とまらぬ はやさだね！ どうくつの おくから「きいろの ほし」を ゲットしたよ！",
      desc: {
        easy: "ほしと いちごを キャッチ！ いたずらぐもは ガマン！",
        normal: "おだいに あわせて すばやく タッチ！ ルールチェンジもあるよ！"
      }
    },
    {
      id: "logic",
      chapterNum: 5,
      chapterLabel: "だい5しょう（ボス）",
      title: "にじのおしろ ひらめきバトル",
      shortTitle: "ひらめきバトル",
      icon: "🏰",
      shardName: "にじいろの ほし",
      shardEmoji: "🌈",
      themeClass: "node-logic",
      speakerEmoji: "🌩️",
      speakerName: "いたずらぐも ボス",
      introText: "フハハハ！ ここまで きたか！ わしの『ひらめき ナゾトキ』に 5もん かてたら、さいごの ほしを かえしてやろう！",
      clearText: "うわーん、まいった〜！ ごめんなさい！ さいごの「にじいろの ほし」を かえすよ！",
      desc: {
        easy: "ならびの きそくを あてて、ひらめきビームを うとう！",
        normal: "かたちと いろの ナゾトキで ボスに ひらめきビーム！"
      }
    }
  ];

  const ENDING = {
    title: "にじの おしろに ひかりが もどったよ！",
    subtitle: "5つの ほしが ぜんぶ あつまったね！",
    text: "ありがとう！ きみの かず・ことば・きおく・アクション・ひらめきの ちからで、にじの しまは まえよりもっと キラキラに なったよ！ いたずらぐもさんも みんなと ともだちに なったんだって！ また いつでも ぼうけんしようね！"
  };

  function getChapter(id) {
    return CHAPTERS.find((c) => c.id === id) || CHAPTERS[0];
  }

  window.PlayGrow.Story = {
    CHAPTERS,
    ENDING,
    getChapter
  };
})();
